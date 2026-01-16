
/********************
 * 全局工具函数
 ********************/
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

/********************
 * PDF.js 初始化
 ********************/
function initPDFJS() {
  if (typeof pdfjsLib === "undefined") {
    console.warn("PDF.js 未加载");
    return;
  }

  const workerPaths = [
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
    "https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
  ];

  pdfjsLib.GlobalWorkerOptions.workerSrc = workerPaths[0];
}

(function tryInit(attempt = 0) {
  if (typeof pdfjsLib !== "undefined") {
    initPDFJS();
  } else if (attempt < 10) {
    setTimeout(() => tryInit(attempt + 1), 200);
  }
})();

/********************
 * 工具函数
 ********************/
function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(
    s % 60
  ).padStart(2, "0")}`;
}

function createObjectURLSafe(file) {
  return window.URL ? window.URL.createObjectURL(file) : null;
}

/********************
 * EventBus
 ********************/
class EventBus {
  constructor() {
    this.listeners = {};
  }
  on(e, fn) {
    (this.listeners[e] ||= []).push(fn);
  }
  emit(e, payload) {
    (this.listeners[e] || []).forEach((fn) => fn(payload));
  }
}

const bus = new EventBus();

/********************
 * App State
 ********************/
const appState = {
  pdfFile: null,
  extractedText: "",
  summaryText: "",
  audioUrl: "",
  videoUrl: "",
  avatarImageUrl: "",
  apiToken: "",
  apiUrl: "https://ark.cn-beijing.volces.com/api/v3/responses",
  tone: "neutral",
  isProcessing: false,
};

/********************
 * AI Pipeline（模块化对象）
 ********************/
const AIPipeline = {
  async extractPDFText(file) {
    if (!pdfjsLib) throw new Error("PDF.js 未加载");

    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;

    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const pageText = tc.items.map((i) => i.str).join(" ").trim();
      if (pageText) text += `\n\n--- 第 ${i} 页 ---\n${pageText}`;
    }
    return text.trim();
  },

  async summarizeText(text, apiToken, apiUrl, tone, onChunk) {
    const prompt = `请将以下内容整理为演讲稿，风格：${tone}\n\n${text}`;

    const resp = await fetch(
      apiUrl,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "deepseek-v3-2-251201",
          stream: true,
          input: [{ role: "user", content: [{ type: "input_text", text: prompt }] }],
        }),
      }
    );

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let full = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = decoder.decode(value).split("\n");
      for (const line of lines) {
        if (line.startsWith("data: ")) {
          try {
            const json = JSON.parse(line.slice(6));
            const delta = json?.output?.choices?.[0]?.delta?.content;
            if (delta) {
              full += delta;
              onChunk?.(full);
            }
          } catch {}
        }
      }
    }
    return full;
  },

  async synthesizeAudio() {
    return "audio-placeholder-url";
  },

  async synthesizeVideo() {
    return "video-placeholder-url";
  },
};

/********************
 * Player（Web Speech）
 ********************/
const Player = {
  play(text) {
    if (!("speechSynthesis" in window)) {
      alert("浏览器不支持语音合成");
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    speechSynthesis.speak(u);
  },
};

/********************
 * UI 逻辑
 ********************/
function resetApp() {
  Object.assign(appState, {
    pdfFile: null,
    extractedText: "",
    summaryText: "",
    audioUrl: "",
    videoUrl: "",
    avatarImageUrl: "",
    isProcessing: false,
  });

  $("#extracted-text").value = "";
  $("#summary-text").value = "";
}

async function processPDFPipeline() {
  if (!appState.pdfFile) return alert("请上传 PDF");
  if (!appState.apiToken) return alert("请填写 API Token");
  if (!appState.apiUrl) return alert("请填写 API 后端 URL");

  const btn = document.getElementById("btn-start-process");
  btn.disabled = true;
  const statusLabel = document.getElementById("progress-status-label");
  if (statusLabel) {
    statusLabel.textContent = "处理中...";
    statusLabel.className = "status-label status-processing";
  }
  const stepPdf = document.getElementById("step-status-pdf");
  const stepSummary = document.getElementById("step-status-summary");
  const stepAudio = document.getElementById("step-status-audio");
  const stepVideo = document.getElementById("step-status-video");
  if (stepPdf) stepPdf.textContent = "正在提取...";
  if (stepSummary) stepSummary.textContent = "等待中...";
  if (stepAudio) stepAudio.textContent = "等待中...";
  if (stepVideo) stepVideo.textContent = "等待中...";
  try {
    const text = await AIPipeline.extractPDFText(appState.pdfFile);
    appState.extractedText = text;
    $("#extracted-text").value = text;
    if (stepPdf) stepPdf.textContent = "完成";
    if (stepSummary) stepSummary.textContent = "总结中...";

    const summary = await AIPipeline.summarizeText(
      text,
      appState.apiToken,
      appState.apiUrl,
      appState.tone,
      (chunk) => { $("#summary-text").value = chunk; }
    );

    appState.summaryText = summary;
    if (stepSummary) stepSummary.textContent = "完成";
    if (stepAudio) stepAudio.textContent = "合成中...";
    appState.audioUrl = await AIPipeline.synthesizeAudio(summary);
    if (stepAudio) stepAudio.textContent = "完成";
    if (statusLabel) {
      statusLabel.textContent = "已完成";
      statusLabel.className = "status-label status-done";
    }
    btn.disabled = false;
  } catch (e) {
    console.error(e);
    alert(e.message);
    if (statusLabel) {
      statusLabel.textContent = "出错";
      statusLabel.className = "status-label status-error";
    }
    btn.disabled = false;
  }
}async function processPDFPipeline() {
  if (!appState.pdfFile) return alert("请上传 PDF");
  if (!appState.apiToken) return alert("请填写 API Token");
  if (!appState.apiUrl) return alert("请填写 API 后端 URL");

  const btn = document.getElementById("btn-start-process");
  btn.disabled = true;
  const statusLabel = document.getElementById("progress-status-label");
  if (statusLabel) {
    statusLabel.textContent = "处理中...";
    statusLabel.className = "status-label status-processing";
  }
  const stepPdf = document.getElementById("step-status-pdf");
  const stepSummary = document.getElementById("step-status-summary");
  const stepAudio = document.getElementById("step-status-audio");
  const stepVideo = document.getElementById("step-status-video");
  if (stepPdf) stepPdf.textContent = "正在提取...";
  if (stepSummary) stepSummary.textContent = "等待中...";
  if (stepAudio) stepAudio.textContent = "等待中...";
  if (stepVideo) stepVideo.textContent = "等待中...";
  try {
    const text = await AIPipeline.extractPDFText(appState.pdfFile);
    appState.extractedText = text;
    $("#extracted-text").value = text;
    if (stepPdf) stepPdf.textContent = "完成";
    if (stepSummary) stepSummary.textContent = "总结中...";

    const summary = await AIPipeline.summarizeText(
      text,
      appState.apiToken,
      appState.apiUrl,
      appState.tone,
      (chunk) => { $("#summary-text").value = chunk; }
    );

    appState.summaryText = summary;
    if (stepSummary) stepSummary.textContent = "完成";
    if (stepAudio) stepAudio.textContent = "合成中...";
    appState.audioUrl = await AIPipeline.synthesizeAudio(summary);
    if (stepAudio) stepAudio.textContent = "完成";
    if (statusLabel) {
      statusLabel.textContent = "已完成";
      statusLabel.className = "status-label status-done";
    }
    btn.disabled = false;
  } catch (e) {
    console.error(e);
    alert(e.message);
    if (statusLabel) {
      statusLabel.textContent = "出错";
      statusLabel.className = "status-label status-error";
    }
    btn.disabled = false;
  }
}

async function generateVideo() {
  appState.videoUrl = await AIPipeline.synthesizeVideo(
    appState.audioUrl,
    appState.avatarImageUrl
  );
  $("#video-preview").innerText = "视频合成占位完成";
}

/********************
 * 文件处理
 ********************/
function handlePdfFile(files) {
  const file = files[0];
  if (!file || !file.name.endsWith(".pdf")) {
    alert("请选择 PDF 文件");
    return;
  }
  appState.pdfFile = file;
  // 显示文件名
  $("#pdf-info").textContent = `已上传: ${file.name}`;
  // 自动开始处理PDF文本提取
  // if (appState.apiToken) {
  //   processPDFPipeline();
  // }
  checkStartButtonState();
}

function initAvatar(files) {
  const file = files[0];
  if (!file || !file.type.startsWith("image/")) return;
  appState.avatarImageUrl = createObjectURLSafe(file);
  $("#avatar-photo").src = appState.avatarImageUrl;
  $("#avatar-info").innerHTML = `已上传: ${file.name}<br><img src='${appState.avatarImageUrl}' alt='预览' style='max-width:80px;max-height:80px;margin-top:4px;'>`;
}

function checkStartButtonState() {
  const btn = document.getElementById("btn-start-process");
  if (appState.pdfFile && appState.apiToken && appState.apiUrl) {
    btn.disabled = false;
  } else {
    btn.disabled = true;
  }
}
/********************
 * 初始化
 ********************/
function init() {
  $("#pdf-input").addEventListener("change", (e) => handlePdfFile(e.target.files));
  $("#avatar-input").addEventListener("change", (e) => initAvatar(e.target.files));
  $("#api-token").addEventListener("input", (e) => {
    appState.apiToken = e.target.value;
    checkStartButtonState();
  });
  $("#api-url").addEventListener("input", (e) => {
    appState.apiUrl = e.target.value;
    checkStartButtonState();
  });
  checkStartButtonState();
  $("#btn-start-process").addEventListener("click", processPDFPipeline);
  $("#btn-generate-video").addEventListener("click", generateVideo);
  $("#btn-reset").addEventListener("click", resetApp);
}

document.readyState === "loading"
  ? document.addEventListener("DOMContentLoaded", init)
  : init();
