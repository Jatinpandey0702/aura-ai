const { handler } = require("../backend/lambda/index");

module.exports = async (req, res) => {
  const body =
    typeof req.body === "string"
      ? req.body
      : req.body
      ? JSON.stringify(req.body)
      : null;

  const event = {
    httpMethod: req.method,
    path: "/api/analyze",
    rawPath: "/api/analyze",
    headers: req.headers,
    body,
    isBase64Encoded: false,
  };

  const result = await handler(event);
  res.status(result.statusCode || 200);
  if (result.headers) {
    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }
  }
  res.send(result.body || "");
};
