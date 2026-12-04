#!/usr/bin/env bash
set -euo pipefail

GEMINI_API_KEY="${1:-${GEMINI_API_KEY:-}}"
GEMINI_MODEL="${2:-gemini-3.5-flash-lite}"
REGION="${3:-us-east-1}"
STACK_NAME="${4:-aura-ai-stack}"

if [[ -z "$GEMINI_API_KEY" ]]; then
  echo "Usage: ./deploy.sh <GEMINI_API_KEY> [GEMINI_MODEL] [REGION] [STACK_NAME]"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
LAMBDA_DIR="$ROOT_DIR/backend/lambda"
LAMBDA_ZIP="$ROOT_DIR/backend/lambda.zip"
TEMPLATE_FILE="$SCRIPT_DIR/cloudformation.yaml"
APP_JS="$ROOT_DIR/app.js"

echo "1. Verifying AWS CLI credentials..."
aws sts get-caller-identity --region "$REGION" >/dev/null

echo "2. Packaging Lambda function..."
rm -f "$LAMBDA_ZIP"
(cd "$LAMBDA_DIR" && zip -q -r "$LAMBDA_ZIP" index.js)

echo "3. Deploying CloudFormation stack '$STACK_NAME'..."
aws cloudformation deploy \
  --template-file "$TEMPLATE_FILE" \
  --stack-name "$STACK_NAME" \
  --region "$REGION" \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides "GeminiApiKey=$GEMINI_API_KEY" "GeminiModel=$GEMINI_MODEL"

get_output() {
  aws cloudformation describe-stacks \
    --stack-name "$STACK_NAME" \
    --region "$REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" \
    --output text
}

BUCKET_NAME="$(get_output FrontendBucketName)"
DIST_ID="$(get_output DistributionId)"
CLOUDFRONT_URL="$(get_output CloudFrontUrl)"
API_URL="$(get_output ApiGatewayUrl)"
LAMBDA_NAME="$(get_output LambdaFunctionName)"

echo "4. Updating Lambda function code..."
aws lambda update-function-code \
  --function-name "$LAMBDA_NAME" \
  --zip-file "fileb://$LAMBDA_ZIP" \
  --region "$REGION" >/dev/null

echo "5. Injecting API Gateway URL into app.js and syncing static assets to S3..."
APP_JS_BACKUP="$(mktemp)"
cp "$APP_JS" "$APP_JS_BACKUP"
trap 'cp "$APP_JS_BACKUP" "$APP_JS"; rm -f "$APP_JS_BACKUP"' EXIT

sed -i.bak "s|const API_BASE_URL = \".*\";|const API_BASE_URL = \"$API_URL\";|" "$APP_JS"
rm -f "$APP_JS.bak"

aws s3 cp "$ROOT_DIR/index.html" "s3://$BUCKET_NAME/index.html" --region "$REGION"
aws s3 cp "$ROOT_DIR/style.css" "s3://$BUCKET_NAME/style.css" --region "$REGION"
aws s3 cp "$APP_JS" "s3://$BUCKET_NAME/app.js" --region "$REGION"
aws s3 sync "$ROOT_DIR/assets" "s3://$BUCKET_NAME/assets" --region "$REGION"

echo "6. Invalidating CloudFront cache..."
aws cloudfront create-invalidation \
  --distribution-id "$DIST_ID" \
  --paths "/*" >/dev/null

echo ""
echo "Deployment complete!"
echo "Live Aura AI URL: $CLOUDFRONT_URL"
echo "API Gateway URL:  $API_URL"
