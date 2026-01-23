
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
      (chunk) => {
        const textarea = document.getElementById("summary-text");
        textarea.value = chunk;
        textarea.scrollTop = textarea.scrollHeight;
      }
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
    // 自动播放 demo.mp4
    const videoPreview = document.getElementById("video-preview");
    if (videoPreview) {
      videoPreview.innerHTML = `<video id="demo-video" src="demo.mp4" controls autoplay style="width:100%;height:100%;object-fit:contain;display:block;background:#000;border-radius:10px;min-height:180px;"></video>`;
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
  // 可选：如需保留原有合成逻辑可放开下方注释
  // appState.videoUrl = await AIPipeline.synthesizeVideo(
  //   appState.audioUrl,
  //   appState.avatarImageUrl
  // );
  // 自动播放 demo.mp4
  const videoPreview = document.getElementById("video-preview");
  if (videoPreview) {
    videoPreview.innerHTML = `<video id="demo-video" src="demo.mp4" controls autoplay style="width:100%;height:100%;object-fit:contain;display:block;background:#000;border-radius:10px;min-height:180px;"></video>`;
  }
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
  const statusText = `已上传: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
  // 显示文件名
  $("#pdf-info").textContent = statusText;
  // 更新状态栏
  const pdfStatus = document.getElementById('pdf-status');
  if (pdfStatus) {
    pdfStatus.textContent = statusText;
  }
  // 自动开始处理PDF文本提取
  // if (appState.apiToken) {
  //   processPDFPipeline();
  // }
  checkStartButtonState();
}

function initAvatar(files) {
  const file = files[0];
  if (!file) return;
  const url = createObjectURLSafe(file);
  appState.avatarImageUrl = url;
  const statusText = `已上传: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
  let infoHtml = `<span>${statusText}</span>`;
  if (file.type.startsWith("image/")) {
    $("#avatar-photo").src = url;
    infoHtml += `<br><img src='${url}' alt='预览' style='max-width:80px;max-height:80px;margin-top:4px;'>`;
  } else if (file.type.startsWith("video/")) {
    $("#avatar-photo").src = "";
    infoHtml += `<br><video src='${url}' controls style='max-width:120px;max-height:80px;margin-top:4px;background:#000;border-radius:6px;'></video>`;
  }
  // 其他类型也显示文件名
  $("#avatar-info").innerHTML = infoHtml;
  
  // 更新状态栏
  const avatarStatus = document.getElementById('avatar-status');
  if (avatarStatus) {
    avatarStatus.textContent = statusText;
  }
}

function handleAudio(files) {
  const file = files[0];
  if (!file) return;
  const url = createObjectURLSafe(file);
  const statusText = `已上传: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
  const audioInfo = document.getElementById('audio-info');
  if (audioInfo) {
    audioInfo.innerHTML = `<span>${statusText}</span><br><audio src='${url}' controls style='max-width:120px;margin-top:4px;'></audio>`;
  }
  
  // 更新状态栏
  const audioStatus = document.getElementById('audio-status');
  if (audioStatus) {
    audioStatus.textContent = statusText;
  }
}

function checkStartButtonState() {
  const btn = document.getElementById("btn-start-process");
  if (appState.pdfFile && appState.apiToken && appState.apiUrl) {
    btn.disabled = false;
  } else {
    btn.disabled = true;
  }
}

// 将这段代码移到正确的初始化位置
function initFileUploadHandlers() {
    // 监听视频/图像文件上传
    const avatarInput = document.getElementById('avatar-input');
    const uploadedVideo = document.getElementById('uploaded-video');
    const videoPreviewPlaceholder = document.getElementById('video-preview-placeholder');
    
    avatarInput.addEventListener('change', function(e) {
        const files = e.target.files;
        if (files.length > 0) {
            const file = files[0];
            if (file && (file.type.startsWith('video/') || file.type.startsWith('image/'))) {
                
                // 更新状态栏
                const avatarStatus = document.getElementById('avatar-status');
                if (avatarStatus) {
                    avatarStatus.textContent = `已上传: ${file.name}`;
                }
                
                // 如果是视频文件，创建预览
                if (file.type.startsWith('video/')) {
                    const url = URL.createObjectURL(file);
                    
                    // 隐藏占位符，显示视频
                    videoPreviewPlaceholder.style.display = 'none';
                    uploadedVideo.style.display = 'block';
                    
                    // 设置视频源
                    uploadedVideo.src = url;
                    
                    // 清理之前的对象URL以避免内存泄漏
                    uploadedVideo.onloadeddata = function() {
                        URL.revokeObjectURL(url); // 视频元数据加载完成后释放URL
                    };
                } 
                // 如果是图像文件，也可以显示预览（但不是视频）
                else if (file.type.startsWith('image/')) {
                    const url = URL.createObjectURL(file);
                    
                    // 隐藏占位符，显示图像
                    videoPreviewPlaceholder.style.display = 'none';
                    uploadedVideo.style.display = 'block';
                    
                    // 设置图像源
                    uploadedVideo.src = url;
                    
                    // 清理对象URL
                    setTimeout(() => URL.revokeObjectURL(url), 100);
                }
            }
        }
    });
    
    // 添加对音频输入的监听，确保音频状态更新
    const audioInput = document.getElementById('audio-input');
    if (audioInput) {
        audioInput.addEventListener('change', function(e) {
            const files = e.target.files;
            if (files.length > 0) {
                const file = files[0];
                if (file) {
                    // 更新状态栏
                    const audioStatus = document.getElementById('audio-status');
                    if (audioStatus) {
                        audioStatus.textContent = `已上传: ${file.name}`;
                    }
                    
                    // 更新音频信息区
                    const audioInfo = document.getElementById('audio-info');
                    if (audioInfo) {
                        audioInfo.innerHTML = `已上传: ${file.name}`;
                    }
                }
            }
        });
    }
    
    // 添加对PDF输入的监听，确保PDF状态更新
    const pdfInput = document.getElementById('pdf-input');
    if (pdfInput) {
        pdfInput.addEventListener('change', function(e) {
            const files = e.target.files;
            if (files.length > 0) {
                const file = files[0];
                if (file && file.name.endsWith('.pdf')) {
                    // 更新状态栏
                    const pdfStatus = document.getElementById('pdf-status');
                    if (pdfStatus) {
                        pdfStatus.textContent = `已上传: ${file.name}`;
                    }
                    
                    // 更新PDF信息区
                    const pdfInfo = document.getElementById('pdf-info');
                    if (pdfInfo) {
                        pdfInfo.innerHTML = `已上传: ${file.name}`;
                    }
                }
            }
        });
    }
}

/********************
 * 初始化
 ********************/
function init() {
  $("#pdf-input").addEventListener("change", (e) => handlePdfFile(e.target.files));
  $("#avatar-input").addEventListener("change", (e) => initAvatar(e.target.files));
  $("#audio-input").addEventListener("change", (e) => handleAudio(e.target.files));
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
  
  // 调用新的初始化函数
  initFileUploadHandlers();
}

document.readyState === "loading"
  ? document.addEventListener("DOMContentLoaded", init)
  : init();
// 2f7c7db0-c8e0-498d-97ab-2d8a01cf3310