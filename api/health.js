const { handler } = require("../backend/lambda/index");

module.exports = async (req, res) => {
  const event = {
    httpMethod: req.method,
    path: "/api/health",
    rawPath: "/api/health",
    headers: req.headers,
    body: null,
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
