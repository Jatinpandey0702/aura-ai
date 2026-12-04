const ALLOWED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_PAYLOAD_BYTES = 6 * 1024 * 1024; // 6MB boundary

function buildCorsHeaders() {
  return {
    "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json",
  };
}

function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: buildCorsHeaders(),
    body: JSON.stringify(body),
  };
}

function parseRequestBody(event) {
  if (!event || event.body == null) return {};
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;

  if (Buffer.byteLength(raw, "utf8") > MAX_PAYLOAD_BYTES) {
    const err = new Error("Payload exceeds 6MB limit.");
    err.statusCode = 413;
    throw err;
  }

  return typeof raw === "string" ? JSON.parse(raw) : raw;
}

function normalizeImages(payload) {
  const images = [];
  if (Array.isArray(payload.images)) {
    for (const item of payload.images) {
      if (item && item.data) {
        images.push({
          data: item.data,
          mimeType: item.mimeType || "image/jpeg",
        });
      }
    }
  } else if (payload.image) {
    images.push({
      data: payload.image,
      mimeType: payload.mimeType || "image/jpeg",
    });
  }

  if (images.length > 10) {
    const err = new Error("A maximum of 10 images is allowed per request.");
    err.statusCode = 400;
    throw err;
  }

  for (const img of images) {
    if (!ALLOWED_MIME_TYPES.has(img.mimeType)) {
      const err = new Error(`Unsupported MIME type: ${img.mimeType}`);
      err.statusCode = 400;
      throw err;
    }
    if (typeof img.data !== "string" || img.data.length === 0) {
      const err = new Error("Invalid base64 image data.");
      err.statusCode = 400;
      throw err;
    }
  }

  return images;
}

exports.handler = async (event) => {
  const method =
    event?.requestContext?.http?.method || event?.httpMethod || "GET";
  const path =
    event?.rawPath || event?.path || "/";

  if (method === "OPTIONS") {
    return {
      statusCode: 204,
      headers: buildCorsHeaders(),
      body: "",
    };
  }

  if (method === "GET" && (path === "/" || path === "/api/health")) {
    return jsonResponse(200, {
      status: "healthy",
      service: "Aura AI",
    });
  }

  if (method === "POST" && (path === "/analyze" || path === "/api/analyze")) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return jsonResponse(500, {
        success: false,
        error: "Server configuration error: GEMINI_API_KEY is not set.",
      });
    }

    try {
      const payload = parseRequestBody(event);
      const prompt = (payload.prompt || "").trim();
      const images = normalizeImages(payload);

      if (!prompt && images.length === 0) {
        return jsonResponse(400, {
          success: false,
          error: "Provide a text prompt or at least one image.",
        });
      }

      const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
      const parts = [];

      for (const img of images) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data,
          },
        });
      }

      parts.push({
        text: prompt || "Analyze the attached image(s).",
      });

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const geminiRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
        }),
      });

      const geminiData = await geminiRes.json();
      if (!geminiRes.ok) {
        const msg =
          geminiData?.error?.message ||
          `Gemini API error (${geminiRes.status})`;
        return jsonResponse(geminiRes.status, {
          success: false,
          error: msg,
        });
      }

      const text =
        geminiData?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join("") || "";

      return jsonResponse(200, {
        success: true,
        text,
        model,
      });
    } catch (err) {
      return jsonResponse(err.statusCode || 400, {
        success: false,
        error: err.message || "Bad request",
      });
    }
  }

  return jsonResponse(404, {
    success: false,
    error: `Route not found: ${method} ${path}`,
  });
};
