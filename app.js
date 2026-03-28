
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
  audioFile: null,
  audioUrl: "",
  audioText: "",
  videoFile: null,
  videoUrl: "",
  avatarImageUrl: "",
  apiToken: "sk-default-token-placeholder",
  apiUrl: "https://ark.cn-beijing.volces.com/api/v3/responses",
  backendUrl: "http://localhost:8080",
  tone: "neutral",
  isProcessing: false,
  sessionId: null,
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

    // 这个while循环用于持续读取流式API响应的数据
    while (true) {
      // 从响应流中读取一块数据
      const { value, done } = await reader.read();
      
      // 如果流已经结束，则退出循环
      if (done) break;
      
      // 将二进制数据解码为文本，并按换行符分割成多行
      const lines = decoder.decode(value).split("\n");
      
      // 遍历每一行数据
      for (const line of lines) {
        // 检查是否是以 "data: " 开头的行（这是Server-Sent Events格式）
        if (line.startsWith("data: ")) {
          try {
            // 解析JSON数据，去掉 "data: " 前缀
            const json = JSON.parse(line.slice(6));
            
            // console.log(json);
            // 提取响应中的增量内容
            // const delta = json?.output?.choices?.[0]?.delta?.content;
            const delta = json?.delta; 
            // 如果有内容，则添加到完整文本中，并触发回调函数更新UI
            if (delta) {
              full += delta;
              onChunk?.(full); // 调用回调函数，实时更新摘要文本框
            }
          } catch {} // 忽略解析错误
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
    audioFile: null,
    audioUrl: "",
    audioText: "",
    videoFile: null,
    videoUrl: "",
    avatarImageUrl: "",
    isProcessing: false,
    sessionId: null,
  });

  $("#extracted-text").value = "";
  $("#summary-text").value = "";
  $("#audio-text").value = "";
}

async function processPDFPipeline() {
  if (!appState.pdfFile) return alert("请上传 PDF");
  if (!appState.apiToken) return alert("请填写 API Token");
  if (!appState.apiUrl) return alert("请填写 API 后端 URL");

  appState.isProcessing = true; // 设置处理状态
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
    // const videoPreview = document.getElementById("video-preview");
    // if (videoPreview) {
    //   videoPreview.innerHTML = `<video id="demo-video" src="demo.mp4" controls autoplay style="width:100%;height:100%;object-fit:contain;display:block;background:#000;border-radius:10px;min-height:180px;"></video>`;
    // }
    btn.disabled = false;
    document.getElementById("btn-generate-video").disabled = false;
  } catch (e) {
    console.error(e);
    alert(e.message);
    if (statusLabel) {
      statusLabel.textContent = "出错";
      statusLabel.className = "status-label status-error";
    }
    btn.disabled = false;
  } finally {
    appState.isProcessing = false; // 确保处理状态被重置
  }
}

// 生成 Session ID
function generateSessionId() {
  return 'session_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

// 文本转 File 对象
function textToFile(content, filename) {
  return new File([content], filename, { type: 'text/plain' });
}

// 上传文件到后端
async function uploadFilesToBackend(sessionId, files) {
  const formData = new FormData();
  
  // 添加各个文件
  if (files.pdf) formData.append('pdf', files.pdf);
  if (files.pdfText) formData.append('pdf_text', files.pdfText);
  if (files.video) formData.append('video', files.video);
  if (files.audio) formData.append('audio', files.audio);
  if (files.audioText) formData.append('audio_text', files.audioText);
  
  const response = await fetch(`${appState.backendUrl}/upload`, {
    method: 'POST',
    headers: {
      'X-Session-ID': sessionId
    },
    body: formData
  });
  
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error(error.error || `Upload failed: ${response.statusText}`);
  }
  
  return await response.json();
}

// 调用视频生成接口
async function initiateVideoGeneration(sessionId, uploadedPaths) {
  // 发起请求，后端可能以流式输出合成日志
  const resp = await fetch(`${appState.backendUrl}/generate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      session_id: sessionId,
      pdf_file: uploadedPaths.pdf,
      pdf_text: uploadedPaths.pdf_text,
      video_file: uploadedPaths.video,
      audio_file: uploadedPaths.audio,
      audio_text: uploadedPaths.audio_text
    })
  });

  if (!resp.ok) {
    const error = await resp.json().catch(() => ({ error: resp.statusText }));
    throw new Error(error.error || `Generate failed: ${resp.statusText}`);
  }

  // 如果后端返回流式响应（chunked 或 SSE），将流写入 overlay
  if (resp.body) {
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let done = false;
    let buffer = "";
    while (!done) {
      const { value, done: d } = await reader.read();
      done = d;
      if (value) {
        const chunk = decoder.decode(value);
        buffer += chunk;
        // 将 chunk 按行拆分并追加到 overlay
        const lines = buffer.split(/\r?\n/);
        // 保留最后一行（可能不完整）
        buffer = lines.pop();
        for (const line of lines) {
          if (line.trim()) appendGenerationLog(line.trim());
        }
      }
    }
    // 剩余缓冲区作为最后一行
    if (buffer && buffer.trim()) appendGenerationLog(buffer.trim());

    // 尝试把最后的 buffer 或整段解析为 JSON（如果后端在结尾返回 JSON）
    try {
      const parsed = JSON.parse(buffer || '{}');
      return parsed;
    } catch (e) {
      return { raw: buffer };
    }
  }

  return await resp.json();
}

// Overlay 控制函数 - 显示、追加、隐藏
function showGenerationOverlay() {
  const overlay = document.getElementById('generation-overlay');
  const content = document.getElementById('generation-overlay-content');
  if (overlay && content) {
    content.innerHTML = '';
    overlay.style.display = 'flex';
    overlay.classList.remove('overlay-fadeout');
  }
}

function appendGenerationLog(text) {
  const content = document.getElementById('generation-overlay-content');
  if (!content) return;
  const line = document.createElement('div');
  line.className = 'generation-log-line';
  line.textContent = text;
  content.appendChild(line);
  // 保持滚动到底部
  content.scrollTop = content.scrollHeight;
}

function hideGenerationOverlayAfterDelay(delay = 800) {
  const overlay = document.getElementById('generation-overlay');
  if (!overlay) return;
  setTimeout(() => {
    overlay.classList.add('overlay-fadeout');
    setTimeout(() => {
      overlay.style.display = 'none';
      overlay.classList.remove('overlay-fadeout');
    }, 700);
  }, delay);
}

function hideGenerationOverlayImmediate() {
  const overlay = document.getElementById('generation-overlay');
  if (!overlay) return;
  overlay.style.display = 'none';
}

// 轮询视频生成状态
async function pollVideoStatus(sessionId, maxAttempts = 300, interval = 1000) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const response = await fetch(`${appState.backendUrl}/video?file=${sessionId}/output.mp4`);
      if (response.ok) {
        console.log(`Video generation completed on attempt ${i + 1}`);
        return `${appState.backendUrl}/videos/${sessionId}/output.mp4`;
      } else if (response.status !== 404) {
        // 非 404 错误
        const error = await response.json().catch(() => ({ error: response.statusText }));
        throw new Error(error.error || `Check failed: ${response.statusText}`);
      }
    } catch (e) {
      // 404 说明还在生成，继续轮询
      if (!e.message.includes('404')) {
        console.warn(`Poll attempt ${i + 1} error:`, e.message);
      }
    }
    
    // 更新进度提示
    const stepVideo = document.getElementById("step-status-video");
    if (stepVideo) {
      stepVideo.textContent = `等待视频生成... (${i + 1}/${maxAttempts})`;
    }
    
    await new Promise(resolve => setTimeout(resolve, interval));
  }
  
  throw new Error('视频生成超时（5分钟内未完成）');
}

// 视频生成主函数
async function generateVideo() {
  // 检查必要的文件和配置
  if (!appState.audioText) {
    return alert('请输入音频对应的文本内容');
  }
  
  const sessionId = generateSessionId();
  appState.sessionId = sessionId;
  console.log('Generated session ID:', sessionId);
  
  const stepVideo = document.getElementById("step-status-video");
  const statusLabel = document.getElementById("progress-status-label");
  const btn = document.getElementById("btn-generate-video");
  
  try {
    btn.disabled = true;

    // 显示合成日志浮层
    showGenerationOverlay();
    appendGenerationLog('开始生成任务...');

    if (stepVideo) stepVideo.textContent = "准备上传文件...";
    if (statusLabel) {
      statusLabel.textContent = "处理中...";
      statusLabel.className = "status-label status-processing";
    }
    
    // 1. 上传文件
    if (stepVideo) stepVideo.textContent = "上传文件中...";
    console.log('Starting file upload...');
    
    const filesToUpload = {
      pdf: appState.pdfFile,
      pdfText: appState.summaryText ? textToFile(appState.summaryText, 'pdf_summary.txt') : null,
      video: appState.videoFile,
      audio: appState.audioFile,
      audioText: textToFile(appState.audioText, 'audio_text.txt')
    };
    
    // 过滤掉 null 值
    Object.keys(filesToUpload).forEach(key => filesToUpload[key] === null && delete filesToUpload[key]);
    
    const uploadResponse = await uploadFilesToBackend(sessionId, filesToUpload);
    console.log('Upload response:', uploadResponse);
    appendGenerationLog(`文件上传完成: ${uploadResponse.message || ''}`);
    appendGenerationLog(JSON.stringify(uploadResponse.uploaded_files || uploadResponse));
    
    if (stepVideo) stepVideo.textContent = "生成视频中...";
    
    // 2. 调用生成接口
    console.log('Initiating video generation...');
    const generateResponse = await initiateVideoGeneration(sessionId, uploadResponse.uploaded_files);
    console.log('Generate response:', generateResponse);
    appendGenerationLog('开始视频生成任务，后端已接收请求。');
    if (generateResponse && generateResponse.message) appendGenerationLog(generateResponse.message);
    
    // 3. 轮询状态
    if (stepVideo) stepVideo.textContent = "等待视频生成...";
    console.log('Polling for video generation completion...');
    const videoUrl = await pollVideoStatus(sessionId);
    
    appState.videoUrl = videoUrl;
    console.log('Video URL:', videoUrl);
    appendGenerationLog('视频生成完成，地址：' + videoUrl);
    
    // 显示视频
    const videoPreview = document.getElementById("video-preview");
    if (videoPreview) {
      const placeholder = document.getElementById("video-preview-placeholder");
      if (placeholder) placeholder.style.display = 'none';
      
      const existingVideo = document.getElementById("uploaded-video");
      if (existingVideo) {
        existingVideo.src = videoUrl;
        existingVideo.style.display = 'block';
      } else {
        const videoElement = document.createElement('video');
        videoElement.id = 'generated-video';
        videoElement.src = videoUrl;
        videoElement.controls = true;
        videoElement.style.width = '100%';
        videoElement.style.height = '100%';
        videoElement.style.objectFit = 'contain';
        videoPreview.appendChild(videoElement);
      }
    }
    
    if (stepVideo) stepVideo.textContent = "完成";
    if (statusLabel) {
      statusLabel.textContent = "已完成";
      statusLabel.className = "status-label status-done";
    }
    alert('视频生成成功！');
    // 成功后淡出浮层
    hideGenerationOverlayAfterDelay(900);
  } catch (e) {
    console.error('Video generation error:', e);
    alert(`视频生成失败: ${e.message}`);
    appendGenerationLog('合成失败：' + e.message);
    // 错误时保留一段时间以便用户查看
    hideGenerationOverlayAfterDelay(4000);
    if (stepVideo) stepVideo.textContent = "失败";
    if (statusLabel) {
      statusLabel.textContent = "出错";
      statusLabel.className = "status-label status-error";
    }
  } finally {
    btn.disabled = false;
  }
}

/********************
 * 文件处理
 ********************/
function handlePdfFile(files) {
  const file = files[0];
  console.log("Selected file:", file);
  if (!file || !file.name.endsWith(".pdf")) {
    alert("请选择 PDF 文件");
    return;
  }
  appState.pdfFile = file;
  const statusText = `已上传: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
  // 显示文件名
  $("#pdf-info").textContent = statusText;
  // 更新状态栏
  // const pdfStatus = document.getElementById('pdf-status');
  // if (pdfStatus) {
  //   pdfStatus.textContent = statusText;
  // }
  // 自动开始处理PDF文本提取
  // if (appState.apiToken) {
  //   processPDFPipeline();
  // }
  checkStartButtonState();
}

function initAvatar(files) {
  console.log('initAvatar called with files:', files);
  const file = files[0];
  console.log('Selected file:', file);
  if (!file) {
    console.warn('No file selected');
    return;
  }
  const url = createObjectURLSafe(file);
  console.log('File URL:', url);
  appState.avatarImageUrl = url;
  appState.videoFile = file; // 保存文件对象用于上传
  console.log('File type:', file.type, 'File name:', file.name);
  const statusText = `已上传: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
  let infoHtml = `<span>${statusText}</span>`;
  if (file.type.startsWith("image/")) {
    $("#avatar-photo").src = url;
    infoHtml += `<br><img src='${url}' alt='预览' style='max-width:80px;max-height:80px;margin-top:4px;'>`;
  } else if (file.type.startsWith("video/")) {
    // 查找具有avatar-bg类的div元素
    const avatarBgDiv = document.querySelector('.avatar-bg');
    if (avatarBgDiv) {
      // 清空div中的任何现有内容
      avatarBgDiv.innerHTML = '';
      
      // 创建视频元素
      const videoElement = document.createElement('video');
      videoElement.src = url;
      videoElement.controls = true;
      videoElement.style.width = '100%';
      videoElement.style.height = '100%';
      videoElement.style.objectFit = 'contain';
      
      // 将视频元素添加到avatar-bg div中
      avatarBgDiv.appendChild(videoElement);
    }
  }
  // 其他类型也显示文件名
  $("#avatar-info").innerHTML = infoHtml;
  
  // 更新状态栏
  // const avatarStatus = document.getElementById('avatar-status');
  // if (avatarStatus) {
  //   avatarStatus.textContent = statusText;
  // }
}

function handleAudio(files) {
  console.log('handleAudio called with files:', files);
  const file = files[0];
  console.log('Selected audio file:', file);
  if (!file) {
    console.warn('No audio file selected');
    return;
  }
  const url = createObjectURLSafe(file);
  appState.audioFile = file; // 保存文件对象用于上传
  appState.audioUrl = url;
  const statusText = `已上传: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
  const audioInfo = document.getElementById('audio-info');
  if (audioInfo) {
    audioInfo.innerHTML = `<span>${statusText}</span><br><audio src='${url}' controls style='max-width:120px;margin-top:4px;'></audio>`;
  }
  
  // 更新状态栏
  // const audioStatus = document.getElementById('audio-status');
  // if (audioStatus) {
  //   audioStatus.textContent = statusText;
  // }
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
  console.log('Initializing app...');
  const pdfInput = $("#pdf-input");
  const avatarInput = $("#avatar-input");
  const audioInput = $("#audio-input");
  
  console.log('PDF input element:', pdfInput);
  console.log('Avatar input element:', avatarInput);
  console.log('Audio input element:', audioInput);

  if (pdfInput) {
    pdfInput.addEventListener("change", (e) => {
      console.log('PDF file changed');
      handlePdfFile(e.target.files);
    });
  } else {
    console.error('PDF input element not found. Please ensure <input id="pdf-input" type="file"> exists in your HTML.');
  }
  
  avatarInput.addEventListener("change", (e) => {
    console.log('Avatar file changed');
    initAvatar(e.target.files);
  });
  
  audioInput.addEventListener("change", (e) => {
    console.log('Audio file changed');
    handleAudio(e.target.files);
  });
  
  $("#audio-text").addEventListener("input", (e) => {
    appState.audioText = e.target.value;
    console.log('Audio text updated:', appState.audioText);
  });
  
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
  const overlayClose = document.getElementById('generation-overlay-close');
  if (overlayClose) overlayClose.addEventListener('click', () => hideGenerationOverlayImmediate());
  console.log('App initialization complete');
}

document.readyState === "loading"
  ? document.addEventListener("DOMContentLoaded", init)
  : init();
// 2f7c7db0-c8e0-498d-97ab-2d8a01cf3310
