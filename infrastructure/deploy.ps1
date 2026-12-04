param(
    [Parameter(Mandatory = $true)]
    [string]$GeminiApiKey,

    [string]$GeminiModel = "gemini-3.5-flash-lite",
    [string]$Region = "us-east-1",
    [string]$StackName = "aura-ai-stack"
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Resolve-Path (Join-Path $ScriptDir "..")
$LambdaDir = Join-Path $RootDir "backend\lambda"
$LambdaZip = Join-Path $RootDir "backend\lambda.zip"
$TemplateFile = Join-Path $ScriptDir "cloudformation.yaml"
$AppJsPath = Join-Path $RootDir "app.js"

Write-Host "1. Verifying AWS CLI credentials..." -ForegroundColor Cyan
aws sts get-caller-identity --region $Region | Out-Null
if (-not $GeminiApiKey) { throw "GeminiApiKey is required." }

Write-Host "2. Packaging Lambda function..." -ForegroundColor Cyan
if (Test-Path $LambdaZip) { Remove-Item $LambdaZip -Force }
Compress-Archive -Path (Join-Path $LambdaDir "index.js") -DestinationPath $LambdaZip -Force

Write-Host "3. Deploying CloudFormation stack '$StackName'..." -ForegroundColor Cyan
aws cloudformation deploy `
    --template-file $TemplateFile `
    --stack-name $StackName `
    --region $Region `
    --capabilities CAPABILITY_IAM `
    --parameter-overrides "GeminiApiKey=$GeminiApiKey" "GeminiModel=$GeminiModel"

$OutputsJson = aws cloudformation describe-stacks `
    --stack-name $StackName `
    --region $Region `
    --query "Stacks[0].Outputs" `
    --output json | ConvertFrom-Json

$Outputs = @{}
foreach ($item in $OutputsJson) {
    $Outputs[$item.OutputKey] = $item.OutputValue
}

$BucketName = $Outputs["FrontendBucketName"]
$DistId = $Outputs["DistributionId"]
$CloudFrontUrl = $Outputs["CloudFrontUrl"]
$ApiUrl = $Outputs["ApiGatewayUrl"]
$LambdaName = $Outputs["LambdaFunctionName"]

Write-Host "4. Updating Lambda function code..." -ForegroundColor Cyan
aws lambda update-function-code `
    --function-name $LambdaName `
    --zip-file "fileb://$LambdaZip" `
    --region $Region | Out-Null

Write-Host "5. Injecting API Gateway URL into app.js and syncing static assets to S3..." -ForegroundColor Cyan
$OriginalAppJs = Get-Content -Path $AppJsPath -Raw
try {
    $UpdatedAppJs = $OriginalAppJs -replace 'const API_BASE_URL = ".*?";', "const API_BASE_URL = `"$ApiUrl`";"
    Set-Content -Path $AppJsPath -Value $UpdatedAppJs -NoNewline

    aws s3 cp (Join-Path $RootDir "index.html") "s3://$BucketName/index.html" --region $Region
    aws s3 cp (Join-Path $RootDir "style.css") "s3://$BucketName/style.css" --region $Region
    aws s3 cp $AppJsPath "s3://$BucketName/app.js" --region $Region
    aws s3 sync (Join-Path $RootDir "assets") "s3://$BucketName/assets" --region $Region
}
finally {
    # Restore local app.js so secrets/endpoints aren't left hardcoded in source
    Set-Content -Path $AppJsPath -Value $OriginalAppJs -NoNewline
}

Write-Host "6. Invalidating CloudFront cache..." -ForegroundColor Cyan
aws cloudfront create-invalidation `
    --distribution-id $DistId `
    --paths "/*" | Out-Null

Write-Host ""
Write-Host "Deployment complete!" -ForegroundColor Green
Write-Host "Live Aura AI URL: $CloudFrontUrl" -ForegroundColor Green
Write-Host "API Gateway URL:  $ApiUrl" -ForegroundColor Gray
