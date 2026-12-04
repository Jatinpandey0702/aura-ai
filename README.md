# Aura AI — Multimodal Screenshot Assistant

A lightweight, zero-dependency Single-Page Application (SPA) and serverless AWS backend for capturing desktop/tab screenshots, attaching multiple images, and running multimodal analysis via Google Gemini.

## Architecture

- **Frontend**: Pure HTML5, CSS3, and Vanilla JavaScript (`index.html`, `style.css`, `app.js`).
- **Network Isolation**: The browser only communicates with AWS API Gateway (or `localhost:3001` locally). AWS Lambda makes the outbound server-to-server call to Google's Gemini API, keeping `GEMINI_API_KEY` strictly on the server.
- **AWS Hosting**: Private S3 bucket + CloudFront Origin Access Control (OAC) + HTTP API Gateway v2 + Node.js 20.x Lambda.

## Local Testing

1. Copy `.env.example` to `.env` and set your `GEMINI_API_KEY`:
   ```bash
   cp .env.example .env
   ```
2. Start the zero-dependency local server:
   ```bash
   node backend/local-server.js
   ```
3. Open [http://localhost:3001](http://localhost:3001).

## Deploy to AWS

### Windows (PowerShell)
```powershell
.\infrastructure\deploy.ps1 -GeminiApiKey "your_key" -Region "us-east-1"
```

### Linux / macOS
```bash
chmod +x infrastructure/deploy.sh
./infrastructure/deploy.sh "your_key" "gemini-3.5-flash-lite" "us-east-1"
```
