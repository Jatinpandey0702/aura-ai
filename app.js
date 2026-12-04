(() => {
  // Replaced automatically by deploy.ps1 / deploy.sh during AWS deployment.
  // When empty, requests go to the same origin (e.g. local-server.js at http://localhost:3001).
  const API_BASE_URL = "";

  const MAX_ATTACHMENTS = 10;
  const MAX_DIMENSION = 1920;
  const MAX_TOTAL_BYTES = 4.8 * 1024 * 1024; // Stay safely under 5MB

  const state = {
    attachments: [], // { id, name, mimeType, base64, dataUrl, width, height, bytes }
    isSending: false,
    screenshotCount: 0,
  };

  // DOM Elements
  const htmlEl = document.documentElement;
  const statusDot = document.getElementById("statusDot");
  const statusText = document.getElementById("statusText");
  const statusPill = document.getElementById("statusPill");
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const clearChatBtn = document.getElementById("clearChatBtn");
  const chatViewport = document.getElementById("chatViewport");
  const emptyState = document.getElementById("emptyState");
  const starterChips = document.getElementById("starterChips");
  const messagesFeed = document.getElementById("messagesFeed");
  const attachmentStrip = document.getElementById("attachmentStrip");
  const attachmentCounter = document.getElementById("attachmentCounter");
  const captureBtn = document.getElementById("captureBtn");
  const attachBtn = document.getElementById("attachBtn");
  const fileInput = document.getElementById("fileInput");
  const promptInput = document.getElementById("promptInput");
  const sendBtn = document.getElementById("sendBtn");
  const dropOverlay = document.getElementById("dropOverlay");
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxClose = document.getElementById("lightboxClose");

  // Theme Initialization
  const savedTheme = localStorage.getItem("aura_theme") || "light";
  htmlEl.setAttribute("data-theme", savedTheme);

  themeToggleBtn.addEventListener("click", () => {
    const next = htmlEl.getAttribute("data-theme") === "dark" ? "light" : "dark";
    htmlEl.setAttribute("data-theme", next);
    localStorage.setItem("aura_theme", next);
  });

  // Health Check
  async function checkBackendHealth() {
    const healthUrl = API_BASE_URL ? `${API_BASE_URL}/` : "/api/health";
    try {
      const res = await fetch(healthUrl, { method: "GET" });
      if (res.ok) {
        statusDot.className = "status-dot online";
        statusText.textContent = "Connected";
        statusPill.title = "Backend reachable";
        return;
      }
    } catch (_) {
      // Fall through to offline state
    }
    statusDot.className = "status-dot offline";
    statusText.textContent = "Offline";
    statusPill.title = "Backend unreachable";
  }

  checkBackendHealth();

  // Textarea Auto-Resize & Send Button State
  function updateSendButton() {
    const hasText = promptInput.value.trim().length > 0;
    const hasImages = state.attachments.length > 0;
    sendBtn.disabled = state.isSending || (!hasText && !hasImages);
  }

  function autoResizeTextarea() {
    promptInput.style.height = "auto";
    promptInput.style.height = `${Math.min(promptInput.scrollHeight, 180)}px`;
    updateSendButton();
  }

  promptInput.addEventListener("input", autoResizeTextarea);

  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!sendBtn.disabled) {
        sendMessage();
      }
    }
  });

  // Starter Chips
  starterChips.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    promptInput.value = chip.dataset.prompt || "";
    autoResizeTextarea();
    promptInput.focus();
  });

  // Clear Chat
  clearChatBtn.addEventListener("click", () => {
    messagesFeed.innerHTML = "";
    emptyState.hidden = false;
    state.attachments = [];
    renderAttachments();
    promptInput.value = "";
    autoResizeTextarea();
  });

  // Image Optimization (Downscale > 1920px, JPEG 0.85 if large)
  function optimizeCanvasToAttachment(canvas, name, preferredMime) {
    let { width, height } = canvas;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
      const targetW = Math.round(width * ratio);
      const targetH = Math.round(height * ratio);
      const resized = document.createElement("canvas");
      resized.width = targetW;
      resized.height = targetH;
      const ctx = resized.getContext("2d");
      ctx.drawImage(canvas, 0, 0, targetW, targetH);
      canvas = resized;
      width = targetW;
      height = targetH;
    }

    let mimeType = preferredMime === "image/png" ? "image/png" : "image/jpeg";
    let dataUrl = canvas.toDataURL(mimeType, 0.85);
    let base64 = dataUrl.split(",")[1];
    let bytes = Math.ceil((base64.length * 3) / 4);

    // If PNG is still large (> 900KB), convert to high-quality JPEG
    if (mimeType === "image/png" && bytes > 900 * 1024) {
      mimeType = "image/jpeg";
      dataUrl = canvas.toDataURL(mimeType, 0.85);
      base64 = dataUrl.split(",")[1];
      bytes = Math.ceil((base64.length * 3) / 4);
    }

    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      mimeType,
      base64,
      dataUrl,
      width,
      height,
      bytes,
    };
  }

  function getTotalAttachmentBytes() {
    return state.attachments.reduce((sum, item) => sum + item.bytes, 0);
  }

  function addAttachment(item) {
    if (state.attachments.length >= MAX_ATTACHMENTS) {
      alert(`You can attach up to ${MAX_ATTACHMENTS} images per prompt.`);
      return false;
    }
    if (getTotalAttachmentBytes() + item.bytes > MAX_TOTAL_BYTES) {
      alert("Total image payload would exceed 5MB. Please remove an image or use smaller files.");
      return false;
    }
    state.attachments.push(item);
    renderAttachments();
    updateSendButton();
    return true;
  }

  function renderAttachments() {
    if (state.attachments.length === 0) {
      attachmentStrip.hidden = true;
      attachmentStrip.innerHTML = "";
      attachmentCounter.textContent = "";
      return;
    }

    attachmentStrip.hidden = false;
    attachmentStrip.innerHTML = state.attachments
      .map(
        (att) => `
      <div class="attachment-badge" data-id="${att.id}">
        <img src="${att.dataUrl}" alt="${escapeHtml(att.name)}" />
        <div class="attachment-meta">
          <span class="attachment-name" title="${escapeHtml(att.name)}">${escapeHtml(att.name)}</span>
          <span class="attachment-dims">${att.width}×${att.height}</span>
        </div>
        <button type="button" class="attachment-remove" data-remove="${att.id}" aria-label="Remove ${escapeHtml(att.name)}">&times;</button>
      </div>
    `
      )
      .join("");

    attachmentCounter.textContent = `${state.attachments.length}/${MAX_ATTACHMENTS} attached`;
  }

  attachmentStrip.addEventListener("click", (e) => {
    const removeBtn = e.target.closest("[data-remove]");
    if (!removeBtn) return;
    const id = removeBtn.dataset.remove;
    state.attachments = state.attachments.filter((a) => a.id !== id);
    renderAttachments();
    updateSendButton();
  });

  // Native Screen Capture
  captureBtn.addEventListener("click", async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      alert("Screen capture is not supported in this browser.");
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: "always" },
        audio: false,
      });
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      // Wait one frame for dimensions to settle
      await new Promise((r) => requestAnimationFrame(r));

      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      state.screenshotCount += 1;
      const item = optimizeCanvasToAttachment(
        canvas,
        `Screen ${state.screenshotCount}.jpg`,
        "image/jpeg"
      );
      addAttachment(item);
    } catch (err) {
      if (err && err.name !== "AbortError" && err.name !== "NotAllowedError") {
        console.error("Screen capture failed:", err);
      }
    } finally {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
    }
  });

  // File Picker
  attachBtn.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    await handleImageFiles(files);
    fileInput.value = "";
  });

  async function handleImageFiles(files) {
    const valid = files.filter((f) => f.type.startsWith("image/"));
    for (const file of valid) {
      if (state.attachments.length >= MAX_ATTACHMENTS) {
        alert(`Maximum of ${MAX_ATTACHMENTS} images reached.`);
        break;
      }
      const item = await fileToAttachment(file);
      if (item) addAttachment(item);
    }
  }

  function fileToAttachment(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0);
          resolve(optimizeCanvasToAttachment(canvas, file.name || "image.png", file.type));
        };
        img.onerror = () => resolve(null);
        img.src = reader.result;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }

  // Drag & Drop Anywhere on Window
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth += 1;
    dropOverlay.hidden = false;
  });

  window.addEventListener("dragover", (e) => {
    e.preventDefault();
  });

  window.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  });

  window.addEventListener("drop", async (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.hidden = true;
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) {
      await handleImageFiles(files);
    }
  });

  // Clipboard Paste (Ctrl+V)
  window.addEventListener("paste", async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imageFiles = items
      .filter((item) => item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (imageFiles.length > 0) {
      await handleImageFiles(imageFiles);
    }
  });

  // Send Message to AWS API Gateway
  async function sendMessage() {
    const prompt = promptInput.value.trim();
    const imagesToSend = [...state.attachments];
    if (!prompt && imagesToSend.length === 0) return;

    emptyState.hidden = true;
    state.isSending = true;
    updateSendButton();

    // Render user message
    appendUserMessage(prompt, imagesToSend);

    // Clear input
    promptInput.value = "";
    state.attachments = [];
    renderAttachments();
    autoResizeTextarea();

    // Render typing indicator
    const assistantMsgEl = appendAssistantPlaceholder();
    scrollToBottom();

    const analyzeUrl = API_BASE_URL ? `${API_BASE_URL}/api/analyze` : "/api/analyze";

    try {
      const response = await fetch(analyzeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt || "Please analyze these images.",
          images: imagesToSend.map((img) => ({
            data: img.base64,
            mimeType: img.mimeType,
          })),
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || `Request failed with status ${response.status}`);
      }

      const bubble = assistantMsgEl.querySelector(".bubble");
      bubble.innerHTML = `<div class="markdown-body">${renderMarkdown(data.text || "")}</div>`;
    } catch (err) {
      const bubble = assistantMsgEl.querySelector(".bubble");
      bubble.innerHTML = `<div class="markdown-body"><p><strong>Error:</strong> ${escapeHtml(
        err.message || "Failed to reach Aura AI backend."
      )}</p></div>`;
    } finally {
      state.isSending = false;
      updateSendButton();
      scrollToBottom();
    }
  }

  sendBtn.addEventListener("click", sendMessage);

  function appendUserMessage(prompt, images) {
    const msg = document.createElement("div");
    msg.className = "message user";

    const imagesHtml =
      images.length > 0
        ? `<div class="message-images">${images
            .map(
              (img) =>
                `<img src="${img.dataUrl}" alt="${escapeHtml(img.name)}" class="message-thumb" data-full="${img.dataUrl}" />`
            )
            .join("")}</div>`
        : "";

    msg.innerHTML = `
      <div class="bubble">
        ${prompt ? `<div>${escapeHtml(prompt).replace(/\n/g, "<br>")}</div>` : ""}
        ${imagesHtml}
      </div>
    `;
    messagesFeed.appendChild(msg);
  }

  function appendAssistantPlaceholder() {
    const msg = document.createElement("div");
    msg.className = "message assistant";
    msg.innerHTML = `
      <div class="bubble">
        <div class="typing-indicator" aria-label="Aura AI is thinking">
          <span></span><span></span><span></span>
        </div>
      </div>
    `;
    messagesFeed.appendChild(msg);
    return msg;
  }

  function scrollToBottom() {
    chatViewport.scrollTop = chatViewport.scrollHeight;
  }

  // Lightbox
  messagesFeed.addEventListener("click", (e) => {
    const thumb = e.target.closest(".message-thumb");
    if (thumb) {
      lightboxImg.src = thumb.dataset.full || thumb.src;
      lightbox.hidden = false;
      return;
    }

    const copyBtn = e.target.closest(".copy-code-btn");
    if (copyBtn) {
      const pre = copyBtn.closest(".code-block-wrap")?.querySelector("pre code");
      if (pre) {
        navigator.clipboard.writeText(pre.textContent || "");
        const prev = copyBtn.textContent;
        copyBtn.textContent = "Copied!";
        setTimeout(() => {
          copyBtn.textContent = prev;
        }, 1500);
      }
    }
  });

  lightboxClose.addEventListener("click", () => {
    lightbox.hidden = true;
    lightboxImg.src = "";
  });

  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) {
      lightbox.hidden = true;
      lightboxImg.src = "";
    }
  });

  // Lightweight Markdown Renderer
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderMarkdown(md) {
    const codeBlocks = [];
    let text = String(md).replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      const safeLang = escapeHtml(lang || "code");
      const safeCode = escapeHtml(code.replace(/\n$/, ""));
      codeBlocks.push(
        `<div class="code-block-wrap"><div class="code-block-header"><span>${safeLang}</span><button type="button" class="copy-code-btn">Copy</button></div><pre><code>${safeCode}</code></pre></div>`
      );
      return `@@CODEBLOCK_${idx}@@`;
    });

    text = escapeHtml(text);

    // Inline code
    text = text.replace(/`([^`]+)`/g, "<code>$1</code>");
    // Bold
    text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    // Headers
    text = text.replace(/^### (.+)$/gm, "<h3>$1</h3>");
    text = text.replace(/^## (.+)$/gm, "<h2>$1</h2>");
    text = text.replace(/^# (.+)$/gm, "<h1>$1</h1>");

    // Bullet lists
    text = text.replace(/(?:^|\n)((?:[-*] .+(?:\n|$))+)/g, (_, listBlock) => {
      const items = listBlock
        .trim()
        .split("\n")
        .map((line) => `<li>${line.replace(/^[-*] /, "")}</li>`)
        .join("");
      return `\n<ul>${items}</ul>\n`;
    });

    // Paragraphs
    const blocks = text.split(/\n{2,}/).map((b) => {
      const trimmed = b.trim();
      if (!trimmed) return "";
      if (/^<(h[1-3]|ul|ol|div)/.test(trimmed) || /^@@CODEBLOCK_\d+@@$/.test(trimmed)) {
        return trimmed;
      }
      return `<p>${trimmed.replace(/\n/g, "<br>")}</p>`;
    });

    let html = blocks.join("\n");
    codeBlocks.forEach((block, idx) => {
      html = html.replace(`@@CODEBLOCK_${idx}@@`, block);
    });

    return html;
  }
})();
