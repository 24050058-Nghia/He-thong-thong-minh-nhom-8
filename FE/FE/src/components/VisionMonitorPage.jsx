import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Video,
  Camera,
  RefreshCw,
  MonitorPlay,
  ScanEye,
  Laptop,
  Brain,
  Upload,
  ShieldAlert,
  CheckCircle2,
  Sparkles,
  Activity,
  CloudRain,
} from "lucide-react";
import {
  getCameraStreamUrl,
  getCameraSnapshotUrl,
  selectBackendCamera,
  captureBackendCamera,
  fetchAiStatus,
  warmupAiBrain,
  updateAiConfig,
  analyzeCameraWithAi,
  analyzeBase64WithAi,
  fetchRainStatus,
  updateRainConfig,
  analyzeCameraRain,
  analyzeBase64Rain,
  simulateRainState,
  normalizeBaseUrl,
} from "../services/gardenApi.js";

export default function VisionMonitorPage({
  isActive = true,
  telemetry,
  backendUrl,
  backendOnline,
  cameraStatus,
  cameraDevices = [],
  onCameraStatusChange,
  onRefreshCameraDevices,
}) {
  const [fps, setFps] = useState(() => {
    const saved = Number(localStorage.getItem("agrisense_cam_fps"));
    return [5, 10, 15].includes(saved) ? saved : 10;
  });
  const [mode, setMode] = useState(() => {
    const saved = localStorage.getItem("agrisense_cam_mode");
    return ["STREAM", "SNAPSHOT", "WEBCAM"].includes(saved) ? saved : "STREAM";
  });
  const [streamError, setStreamError] = useState(false);
  const [snapTick, setSnapTick] = useState(() => Date.now());
  const [actionNotice, setActionNotice] = useState("");
  const [switchingCam, setSwitchingCam] = useState(false);

  // State cho Webcam trực tiếp từ trình duyệt (getUserMedia)
  const videoRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const activeBrowserCamIdRef = useRef("");
  const [browserCams, setBrowserCams] = useState([]);
  const [selectedBrowserCamId, setSelectedBrowserCamId] = useState(
    () => localStorage.getItem("agrisense_browser_cam_id") || ""
  );
  const [webcamActive, setWebcamActive] = useState(false);
  const [webcamError, setWebcamError] = useState("");

  // State cho Bộ não AI Brain (YOLOv8 Detection + Disease Classification)
  const fileInputRef = useRef(null);
  const [aiStatus, setAiStatus] = useState(null);
  const [aiResult, setAiResult] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiConfigBusy, setAiConfigBusy] = useState(false);

  // State cho Nhận diện mưa thuần Camera + tự động mái che (bỏ qua đóng mái nếu đất quá khô)
  const rainFileInputRef = useRef(null);
  const rainPushBusyRef = useRef(false);
  const [rainStatus, setRainStatus] = useState(null);
  const [rainResult, setRainResult] = useState(null);
  const [rainBusy, setRainBusy] = useState(false);
  const [rainError, setRainError] = useState("");
  const [rainConfigBusy, setRainConfigBusy] = useState(false);

  const loadRainStatusOnce = useCallback(async () => {
    if (!backendOnline) return;
    try {
      const data = await fetchRainStatus(backendUrl);
      if (data) {
        setRainStatus(data);
        if (data.latest) setRainResult(data.latest);
      }
    } catch (_) {}
  }, [backendOnline, backendUrl]);

  useEffect(() => {
    if (!isActive || !backendOnline) return;
    loadRainStatusOnce();
  }, [isActive, backendOnline, loadRainStatusOnce]);

  const rainEnabled = Boolean(rainStatus?.enabled);

  // Khi đang dùng luồng Backend OpenCV và bật nhận diện mưa -> poll nhẹ trạng thái mỗi 1.2s
  useEffect(() => {
    if (!isActive || !backendOnline || !rainEnabled || mode === "WEBCAM") return;
    const timer = setInterval(loadRainStatusOnce, 1200);
    return () => clearInterval(timer);
  }, [isActive, backendOnline, rainEnabled, mode, loadRainStatusOnce]);

  // Khi đang dùng Webcam trình duyệt (getUserMedia) và bật nhận diện mưa -> gửi frame nhỏ 320px lên Backend
  // (Vẫn chạy nền ngay cả khi người dùng chuyển sang tab Điều khiển để xem mái che tự đóng/mở!)
  useEffect(() => {
    if (!backendOnline || !rainEnabled || mode !== "WEBCAM" || !webcamActive) return;
    const timer = setInterval(async () => {
      if (rainPushBusyRef.current) return;
      const video = videoRef.current;
      if (!video || !video.videoWidth) return;
      rainPushBusyRef.current = true;
      try {
        const scale = Math.min(1, 320 / video.videoWidth);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUri = canvas.toDataURL("image/jpeg", 0.72);
        const resp = await analyzeBase64Rain(
          {
            image_base64: dataUri,
            apply_state: true,
            save_annotated: false,
            source: "browser_webcam",
          },
          backendUrl
        );
        if (resp?.status) setRainStatus(resp.status);
        if (resp?.result) setRainResult(resp.result);
      } catch (_) {
      } finally {
        rainPushBusyRef.current = false;
      }
    }, 650);
    return () => clearInterval(timer);
  }, [backendOnline, rainEnabled, mode, webcamActive, backendUrl]);

  const handleToggleRainConfig = async (patch) => {
    if (!backendOnline) return;
    setRainConfigBusy(true);
    setRainError("");
    try {
      const next = await updateRainConfig(patch, backendUrl);
      setRainStatus(next);
      if (next?.latest) setRainResult(next.latest);
    } catch (err) {
      setRainError(`Không cập nhật được cấu hình mưa: ${err?.message}`);
    } finally {
      setRainConfigBusy(false);
    }
  };

  const handleCheckRainNow = async () => {
    if (!backendOnline) {
      setRainError("Cần bật Backend (http://127.0.0.1:8000) để nhận diện mưa qua Camera.");
      return;
    }
    setRainBusy(true);
    setRainError("");
    try {
      let resp;
      if (mode === "WEBCAM") {
        const video = videoRef.current;
        if (!video || !webcamActive || !video.videoWidth) {
          throw new Error("Webcam trình duyệt chưa có tín hiệu hình ảnh.");
        }
        const scale = Math.min(1, 480 / video.videoWidth);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUri = canvas.toDataURL("image/jpeg", 0.85);
        resp = await analyzeBase64Rain(
          { image_base64: dataUri, apply_state: false, save_annotated: true, source: "webcam_snapshot" },
          backendUrl
        );
      } else {
        resp = await analyzeCameraRain({ apply_state: false, save_annotated: true }, backendUrl);
      }
      if (resp?.status) setRainStatus(resp.status);
      if (resp?.result) {
        setRainResult(resp.result);
        setActionNotice(
          `🌧️ Kiểm tra mưa xong (${resp.result.inference_ms} ms): ${resp.result.summary_vi}`
        );
      }
    } catch (err) {
      setRainError(err?.message || "Không thể kiểm tra mưa");
    } finally {
      setRainBusy(false);
    }
  };

  const handleSimulateRain = async (isRaining) => {
    if (!backendOnline) {
      setRainError("Cần bật Backend (http://127.0.0.1:8000) để giả lập test mưa.");
      return;
    }
    setRainBusy(true);
    setRainError("");
    try {
      const resp = await simulateRainState(isRaining, backendUrl);
      if (resp?.status) setRainStatus(resp.status);
      if (resp?.result) setRainResult(resp.result);
      setActionNotice(
        resp?.status?.shade_action_note ||
          (isRaining ? "🌧️ Đã giả lập MƯA." : "🌤️ Đã giả lập TẠNH MƯA.")
      );
    } catch (err) {
      setRainError(err?.message || "Không thể giả lập trạng thái mưa");
    } finally {
      setRainBusy(false);
    }
  };

  const handleUploadRainImage = async (evt) => {
    const file = evt.target.files?.[0];
    evt.target.value = "";
    if (!file) return;
    if (!backendOnline) {
      setRainError("Cần bật Backend để kiểm tra ảnh mưa.");
      return;
    }
    setRainBusy(true);
    setRainError("");
    try {
      const dataUri = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Không đọc được file ảnh"));
        reader.readAsDataURL(file);
      });
      const resp = await analyzeBase64Rain(
        { image_base64: dataUri, apply_state: false, save_annotated: true, source: "upload" },
        backendUrl
      );
      if (resp?.status) setRainStatus(resp.status);
      if (resp?.result) {
        setRainResult(resp.result);
        setActionNotice(`🌧️ Kết quả ảnh "${file.name}": ${resp.result.summary_vi}`);
      }
    } catch (err) {
      setRainError(err?.message || "Không phân tích được ảnh mưa tải lên");
    } finally {
      setRainBusy(false);
    }
  };

  const loadAiStatusOnce = useCallback(async () => {
    if (!backendOnline) return;
    try {
      const data = await fetchAiStatus(backendUrl);
      if (data) {
        setAiStatus(data);
        if (data.latest) setAiResult(data.latest);
      }
    } catch (_) {}
  }, [backendOnline, backendUrl]);

  // Chỉ tải trạng thái AI khi người dùng đang mở tab Camera & AI (0% tải thừa khi ở tab khác)
  useEffect(() => {
    if (!isActive || !backendOnline) return;
    loadAiStatusOnce();
  }, [isActive, backendOnline, loadAiStatusOnce]);

  // Chỉ poll nhẹ mỗi 2.5s khi đang bật AI Quét tự động hoặc model đang nạp lần đầu
  const aiAutoScanOn = Boolean(aiStatus?.config?.auto_scan);
  const aiLoadingNow = Boolean(aiStatus?.loading);
  useEffect(() => {
    if (!isActive || !backendOnline || (!aiAutoScanOn && !aiLoadingNow)) return;
    const timer = setInterval(loadAiStatusOnce, 2500);
    return () => clearInterval(timer);
  }, [isActive, backendOnline, aiAutoScanOn, aiLoadingNow, loadAiStatusOnce]);

  const handleAnalyzeNow = async () => {
    if (!backendOnline) {
      setAiError("Cần bật Backend (http://127.0.0.1:8000) để chạy AI Brain YOLOv8.");
      return;
    }
    setAiBusy(true);
    setAiError("");
    setActionNotice(
      aiStatus?.ready
        ? "🧠 Đang phân tích khung hình bằng YOLOv8..."
        : "🧠 Lần đầu nạp model YOLOv8 (~10–18 giây), các lần sau sẽ chỉ mất < 0.4 giây..."
    );
    try {
      let res;
      if (mode === "WEBCAM") {
        const video = videoRef.current;
        if (!video || !webcamActive || !video.videoWidth) {
          throw new Error("Webcam trình duyệt chưa có tín hiệu hình ảnh.");
        }
        const scale = Math.min(1, 640 / video.videoWidth);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUri = canvas.toDataURL("image/jpeg", 0.86);
        res = await analyzeBase64WithAi(
          { image_base64: dataUri, save_annotated: true },
          backendUrl
        );
      } else {
        res = await analyzeCameraWithAi({ save_annotated: true }, backendUrl);
      }
      setAiResult(res);
      setActionNotice(
        `✅ AI phân tích xong trong ${res.inference_ms} ms • Phát hiện ${res.total_objects} đối tượng.`
      );
      loadAiStatusOnce();
    } catch (err) {
      setAiError(err?.message || "Không thể phân tích AI");
      setActionNotice(`❌ Lỗi AI Brain: ${err?.message || "Unknown"}`);
    } finally {
      setAiBusy(false);
    }
  };

  const handleUploadLeafImage = async (evt) => {
    const file = evt.target.files?.[0];
    evt.target.value = "";
    if (!file) return;
    if (!backendOnline) {
      setAiError("Cần bật Backend để chạy AI Brain trên ảnh tải lên.");
      return;
    }
    setAiBusy(true);
    setAiError("");
    setActionNotice(`🧠 Đang phân tích ảnh "${file.name}" bằng YOLOv8...`);
    try {
      const dataUri = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Không đọc được file ảnh"));
        reader.readAsDataURL(file);
      });
      const res = await analyzeBase64WithAi(
        { image_base64: dataUri, save_annotated: true },
        backendUrl
      );
      setAiResult(res);
      setActionNotice(
        `✅ Đã chẩn đoán "${file.name}" trong ${res.inference_ms} ms (${res.led_status}).`
      );
      loadAiStatusOnce();
    } catch (err) {
      setAiError(err?.message || "Không phân tích được ảnh tải lên");
      setActionNotice(`❌ Lỗi phân tích ảnh: ${err?.message || "Unknown"}`);
    } finally {
      setAiBusy(false);
    }
  };

  const handleToggleAiConfig = async (patch) => {
    if (!backendOnline) return;
    setAiConfigBusy(true);
    setAiError("");
    try {
      const next = await updateAiConfig(patch, backendUrl);
      setAiStatus(next);
      if (next?.latest) setAiResult(next.latest);
    } catch (err) {
      setAiError(`Không cập nhật được cấu hình AI: ${err?.message}`);
    } finally {
      setAiConfigBusy(false);
    }
  };

  const handleWarmupAi = async () => {
    if (!backendOnline) return;
    try {
      const next = await warmupAiBrain(backendUrl);
      setAiStatus(next);
      setActionNotice("🧠 Đang nạp sẵn 2 model YOLOv8 trong nền (không làm chậm Web)...");
    } catch (err) {
      setAiError(err?.message || "Không khởi động được AI warmup");
    }
  };

  useEffect(() => {
    localStorage.setItem("agrisense_cam_mode", mode);
  }, [mode]);

  useEffect(() => {
    localStorage.setItem("agrisense_cam_fps", String(fps));
  }, [fps]);

  useEffect(() => {
    if (selectedBrowserCamId) {
      localStorage.setItem("agrisense_browser_cam_id", selectedBrowserCamId);
    }
  }, [selectedBrowserCamId]);

  const stopBrowserWebcam = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    activeBrowserCamIdRef.current = "";
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setWebcamActive(false);
  }, []);

  const startBrowserWebcam = useCallback(
    async (deviceId = "", forceRestart = false) => {
      if (
        !forceRestart &&
        mediaStreamRef.current &&
        mediaStreamRef.current.active &&
        activeBrowserCamIdRef.current === deviceId &&
        deviceId !== ""
      ) {
        if (videoRef.current && videoRef.current.srcObject !== mediaStreamRef.current) {
          videoRef.current.srcObject = mediaStreamRef.current;
        }
        videoRef.current?.play?.().catch(() => {});
        setWebcamActive(true);
        return;
      }

      stopBrowserWebcam();
      setWebcamError("");
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setWebcamError("Trình duyệt không hỗ trợ Webcam trực tiếp (hãy dùng Chrome/Edge trên localhost).");
        return;
      }
      try {
        let stream;
        let usedDeviceId = deviceId;
        try {
          const constraints = deviceId
            ? { video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }
            : { video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false };
          stream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch (exactErr) {
          // Nếu thiết bị đã lưu trước đó không còn cắm, tự lùi về camera khả dụng
          if (deviceId) {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: false,
            });
            usedDeviceId = "";
          } else {
            throw exactErr;
          }
        }

        mediaStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play?.().catch(() => {});
        }
        setWebcamActive(true);

        const activeTrackDeviceId = stream.getVideoTracks()[0]?.getSettings?.()?.deviceId || usedDeviceId;
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videos = devices.filter((d) => d.kind === "videoinput");
        setBrowserCams(videos);
        const resolvedId = activeTrackDeviceId || videos[0]?.deviceId || "";
        activeBrowserCamIdRef.current = resolvedId;
        if (resolvedId && resolvedId !== selectedBrowserCamId) {
          setSelectedBrowserCamId(resolvedId);
        }
      } catch (err) {
        setWebcamError(`Không mở được Webcam: ${err.message}. Kiểm tra quyền Camera trên trình duyệt hoặc tắt ứng dụng khác đang dùng Webcam.`);
      }
    },
    [stopBrowserWebcam, selectedBrowserCamId]
  );

  useEffect(() => {
    if (mode === "WEBCAM") {
      startBrowserWebcam(selectedBrowserCamId);
    } else {
      stopBrowserWebcam();
    }
  }, [mode, selectedBrowserCamId, startBrowserWebcam, stopBrowserWebcam]);

  // Chỉ dừng Webcam khi thực sự đóng trang/unmount hẳn
  useEffect(() => {
    return () => {
      stopBrowserWebcam();
    };
  }, [stopBrowserWebcam]);

  // Khi quay lại tab Camera sau lúc ẩn bằng CSS, đảm bảo thẻ <video> chạy tiếp mượt mà không reset nguồn
  useEffect(() => {
    if (isActive && mode === "WEBCAM" && videoRef.current && mediaStreamRef.current) {
      if (videoRef.current.srcObject !== mediaStreamRef.current) {
        videoRef.current.srcObject = mediaStreamRef.current;
      }
      videoRef.current.play?.().catch(() => {});
    }
  }, [isActive, mode]);

  // Khi Backend báo camera available trở lại thì tự thử lại luồng MJPEG
  useEffect(() => {
    if (cameraStatus?.available) {
      setStreamError(false);
    }
  }, [cameraStatus?.available, backendUrl, fps]);

  const handleSelectBackendCam = async (idx) => {
    setSwitchingCam(true);
    setActionNotice(`Đang chuyển Backend sang Camera #${idx}...`);
    // Nếu trình duyệt đang giữ Webcam (getUserMedia), nhả thiết bị ra trước để Backend OpenCV mở được ngay
    if (mode === "WEBCAM") {
      stopBrowserWebcam();
      setMode("STREAM");
    }
    try {
      const nextStatus = await selectBackendCamera(idx, backendUrl);
      onCameraStatusChange?.(nextStatus);
      setStreamError(false);
      setSnapTick(Date.now());
      setActionNotice(
        nextStatus?.available
          ? `✅ Backend đã chuyển sang Camera #${nextStatus.camera_index} (${nextStatus.source}).`
          : `⚠️ Không mở được Camera #${idx} trên Backend.`
      );
    } catch (err) {
      setActionNotice(`❌ Lỗi đổi Camera trên Backend: ${err.message}`);
    } finally {
      setSwitchingCam(false);
    }
  };

  const handleCapture = async () => {
    if (mode === "WEBCAM") {
      const video = videoRef.current;
      if (!video || !webcamActive) {
        setActionNotice("⚠️ Webcam trình duyệt chưa sẵn sàng.");
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      const link = document.createElement("a");
      link.download = `webcam_garden_${Date.now()}.jpg`;
      link.href = canvas.toDataURL("image/jpeg", 0.9);
      link.click();
      setActionNotice("✅ Đã chụp & tải ảnh từ Webcam máy tính.");
      return;
    }

    try {
      const data = await captureBackendCamera(backendUrl);
      setActionNotice(`✅ Đã lưu ảnh trên Server: ${data?.filename || "OK"}`);
    } catch (err) {
      setActionNotice(`⚠️ Không chụp được ảnh từ Backend: ${err.message}`);
    }
  };

  const temp = Number(telemetry?.temp ?? 0);
  const hum = Number(telemetry?.hum ?? 0);
  const soil = Number(telemetry?.soil_pct ?? 0);
  const lux = Number(telemetry?.lux ?? 0);
  const shade = telemetry?.shade || "OPEN";

  const camAvailable = Boolean(cameraStatus?.available) && backendOnline;
  const streamUrl = getCameraStreamUrl(backendUrl, fps);
  const snapshotUrl = getCameraSnapshotUrl(backendUrl, snapTick);

  return (
    <>
      <div className="grid-8-4">
        {/* Khung xem trực tiếp Camera (Backend Stream / Snapshot / Webcam trình duyệt) */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                {mode === "WEBCAM" ? (
                  <Laptop size={18} color="var(--emerald)" />
                ) : (
                  <Video size={18} color="var(--emerald)" />
                )}
                <span>
                  {mode === "WEBCAM"
                    ? "Webcam Máy Tính Trực Tiếp (Trình Duyệt)"
                    : "Luồng Trực Tiếp USB Camera / Webcam Từ Backend"}
                </span>
              </div>
              <p className="panel-subtitle">
                {mode === "WEBCAM" ? (
                  <>Nguồn trực tiếp từ Webcam trên máy tính (WebRTC <code>getUserMedia</code>)</>
                ) : (
                  <>
                    Endpoint: <code className="mono-num">{mode === "STREAM" ? streamUrl : snapshotUrl}</code>
                  </>
                )}
              </p>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <div className="filter-bar">
                <button
                  type="button"
                  className={`filter-pill ${mode === "WEBCAM" ? "active" : ""}`}
                  onClick={() => setMode("WEBCAM")}
                >
                  💻 Webcam máy tính
                </button>
                {[5, 10, 15].map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`filter-pill ${fps === f && mode === "STREAM" ? "active" : ""}`}
                    onClick={() => {
                      setMode("STREAM");
                      setFps(f);
                      setStreamError(false);
                    }}
                  >
                    BE {f} FPS
                  </button>
                ))}
                <button
                  type="button"
                  className={`filter-pill ${mode === "SNAPSHOT" ? "active" : ""}`}
                  onClick={() => {
                    setMode("SNAPSHOT");
                    setSnapTick(Date.now());
                    setStreamError(false);
                  }}
                >
                  Ảnh tĩnh BE
                </button>
              </div>

              <button type="button" className="ghost-link-btn" onClick={handleCapture}>
                <Camera size={13} /> Chụp ảnh
              </button>

              <button
                type="button"
                disabled={aiBusy || !backendOnline}
                className="ghost-link-btn"
                style={{
                  background: "var(--emerald-soft)",
                  color: "var(--emerald)",
                  borderColor: "var(--emerald-border)",
                  fontWeight: 800,
                }}
                onClick={handleAnalyzeNow}
              >
                <Brain size={13} /> {aiBusy ? "Đang quét AI..." : "Quét AI Ngay"}
              </button>

              <button
                type="button"
                disabled={aiBusy || !backendOnline}
                className="ghost-link-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={13} /> Tải ảnh test AI
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={handleUploadLeafImage}
              />

              <button
                type="button"
                className="ghost-link-btn"
                onClick={() => {
                  if (mode === "WEBCAM") {
                    startBrowserWebcam(selectedBrowserCamId, true);
                  } else {
                    setStreamError(false);
                    setSnapTick(Date.now());
                  }
                }}
              >
                <RefreshCw size={13} /> Tải lại
              </button>
            </div>
          </div>

          {mode === "WEBCAM" && browserCams.length > 1 ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
              <span style={{ color: "var(--text-secondary)", fontWeight: 700 }}>Chọn thiết bị Webcam:</span>
              <select
                value={selectedBrowserCamId}
                onChange={(e) => setSelectedBrowserCamId(e.target.value)}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "var(--bg-subtle)",
                  color: "var(--text-primary)",
                  fontSize: 12.5,
                }}
              >
                {browserCams.map((cam, idx) => (
                  <option key={cam.deviceId || idx} value={cam.deviceId}>
                    {cam.label || `Webcam #${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {actionNotice ? (
            <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--emerald)" }}>{actionNotice}</div>
          ) : null}

          <div className="camera-viewport">
            {mode === "WEBCAM" ? (
              webcamError ? (
                <div style={{ textAlign: "center", color: "#9ec0ac", padding: 24, maxWidth: 460 }}>
                  <Laptop size={44} color="#f59e0b" style={{ marginBottom: 10 }} />
                  <div style={{ color: "#ecfdf5", fontSize: 15, fontWeight: 800, marginBottom: 6 }}>
                    Chưa mở được Webcam trình duyệt
                  </div>
                  <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>{webcamError}</div>
                </div>
              ) : (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
              )
            ) : backendOnline && !streamError && (camAvailable || mode === "STREAM") ? (
              <img
                key={`${mode}-${fps}-${snapTick}-${cameraStatus?.camera_index ?? 0}`}
                src={mode === "STREAM" ? streamUrl : snapshotUrl}
                alt="Garden USB Camera"
                onError={() => setStreamError(true)}
              />
            ) : (
              <div style={{ textAlign: "center", color: "#9ec0ac", padding: 24, maxWidth: 460 }}>
                <ScanEye size={44} color="#34d399" style={{ marginBottom: 10 }} />
                <div style={{ color: "#ecfdf5", fontSize: 15, fontWeight: 800, marginBottom: 6 }}>
                  {!backendOnline
                    ? `Đang chờ kết nối tới Backend (${backendUrl})`
                    : "Chưa nhận được tín hiệu Camera từ Backend"}
                </div>
                <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                  Bạn có thể bấm <b>💻 Webcam máy tính</b> ở thanh trên để xem ngay bằng Webcam trình duyệt, hoặc chọn cổng{" "}
                  <b>Camera #0 / #1</b> bên phải để chuyển Webcam trên Backend.
                </div>
              </div>
            )}

            <div className="camera-overlay-top">
              <span
                className={`badge ${
                  (mode === "WEBCAM" && webcamActive) || (mode !== "WEBCAM" && camAvailable && !streamError)
                    ? "ok"
                    : "warn"
                }`}
                style={{
                  background:
                    (mode === "WEBCAM" && webcamActive) || (mode !== "WEBCAM" && camAvailable && !streamError)
                      ? "rgba(5, 150, 105, 0.88)"
                      : "rgba(217, 119, 6, 0.88)",
                  color: "#fff",
                }}
              >
                {mode === "WEBCAM"
                  ? webcamActive
                    ? "● LIVE WEBCAM MÁY TÍNH"
                    : "ĐANG MỞ WEBCAM..."
                  : camAvailable && !streamError
                    ? `● LIVE ${mode === "STREAM" ? `${fps} FPS` : "SNAPSHOT"} • CAM #${cameraStatus?.camera_index ?? 0}`
                    : "CHỜ TÍN HIỆU CAMERA"}
              </span>
              <span className="badge neutral mono-num" style={{ background: "rgba(9, 21, 16, 0.78)", color: "#fff" }}>
                Nguồn: {mode === "WEBCAM" ? "browser-webcam" : cameraStatus?.source || "unavailable"}
              </span>
            </div>

            <div className="camera-overlay-bottom mono-num">
              <span>
                Nhiệt độ: {temp.toFixed(1)}°C • Ẩm KK: {hum.toFixed(1)}% • Ẩm đất: {soil}%
              </span>
              <span>
                Ánh sáng: {lux.toLocaleString("vi-VN")} Lux • Mái che: {shade}
              </span>
            </div>
          </div>
        </section>

        {/* Thông tin & Chuyển cổng Webcam / USB Camera trên Backend */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Camera size={18} color="var(--emerald)" />
                <span>Chọn Nguồn Webcam / USB Camera</span>
              </div>
              <p className="panel-subtitle">
                Chuyển cổng trên Backend (<code>/api/camera/select</code>) để đồng bộ cho cả Web & MobileApp
              </p>
            </div>
            <span className={`badge ${camAvailable || webcamActive ? "ok" : "neutral"}`}>
              {mode === "WEBCAM" ? "Webcam Web" : camAvailable ? "Sẵn sàng" : "Chưa kết nối"}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button
              type="button"
              disabled={switchingCam || !backendOnline}
              className={`filter-pill ${mode !== "WEBCAM" && (cameraStatus?.camera_index ?? 0) === 0 ? "active" : ""}`}
              style={{ padding: "10px 8px", fontSize: 12.5 }}
              onClick={() => handleSelectBackendCam(0)}
            >
              💻 BE Webcam #0
            </button>
            <button
              type="button"
              disabled={switchingCam || !backendOnline}
              className={`filter-pill ${mode !== "WEBCAM" && (cameraStatus?.camera_index ?? 0) === 1 ? "active" : ""}`}
              style={{ padding: "10px 8px", fontSize: 12.5 }}
              onClick={() => handleSelectBackendCam(1)}
            >
              📷 BE USB Cam #1
            </button>
          </div>

          <div className="equip-list">
            <div className="equip-row">
              <div className="equip-info">
                <MonitorPlay size={18} color="var(--emerald)" />
                <div>
                  <div className="equip-name">Nguồn đang phát</div>
                  <div className="equip-meta">WebRTC hoặc Backend OpenCV</div>
                </div>
              </div>
              <strong className="mono-num">
                {mode === "WEBCAM" ? "Browser Webcam" : cameraStatus?.source || "unavailable"}
              </strong>
            </div>

            <div className="equip-row">
              <div className="equip-info">
                <Camera size={18} color="var(--sky)" />
                <div>
                  <div className="equip-name">Cổng Camera Backend</div>
                  <div className="equip-meta">Chia sẻ chung cho MobileApp</div>
                </div>
              </div>
              <strong className="mono-num">Index #{cameraStatus?.camera_index ?? 0}</strong>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
            <span style={{ fontSize: 13, fontWeight: 800 }}>
              Cổng quét được trên Backend ({cameraDevices.length}):
            </span>
            <button
              type="button"
              className="ghost-link-btn"
              style={{ padding: "4px 8px", fontSize: 12 }}
              onClick={() => onRefreshCameraDevices?.()}
            >
              <RefreshCw size={12} /> Quét lại
            </button>
          </div>

          {cameraDevices.length === 0 ? (
            <div className="callout info">
              <div>
                <div className="callout-title">Chưa quét thấy thiết bị từ /api/camera/devices</div>
                <div className="callout-desc">
                  Bấm <b>Quét lại</b> sau khi bật Backend, hoặc dùng ngay nút <b>💻 Webcam máy tính</b> bên trái.
                </div>
              </div>
            </div>
          ) : (
            <div className="equip-list">
              {cameraDevices.map((dev) => (
                <div key={dev.index} className="equip-row">
                  <div>
                    <div className="equip-name">
                      Camera Index #{dev.index} {dev.index === 0 ? "(Webcam Laptop)" : "(USB Camera)"}
                    </div>
                    <div className="equip-meta mono-num">
                      Độ phân giải: {dev.width || 640} × {dev.height || 480} px
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={switchingCam}
                    className={`filter-pill ${(cameraStatus?.camera_index ?? 0) === dev.index ? "active" : ""}`}
                    style={{ padding: "5px 10px", fontSize: 11.5 }}
                    onClick={() => handleSelectBackendCam(dev.index)}
                  >
                    {(cameraStatus?.camera_index ?? 0) === dev.index ? "Đang dùng" : "Chọn"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* HÀNG 2: BỘ NÃO AI BRAIN (YOLOv8 Detection + Disease Classification) */}
      <div className="grid-8-4">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Brain size={18} color="var(--emerald)" />
                <span>Chẩn Đoán AI Brain — YOLOv8 Nhận Diện & Phân Loại Bệnh Lá Xà Lách</span>
              </div>
              <p className="panel-subtitle">
                Tích hợp trực tiếp <code>lettuce_best.pt</code> (Phát hiện cây & hư hại) +{" "}
                <code>lettuce_disease_cls_best.pt</code> (Phân loại vi khuẩn / nấm / khỏe mạnh)
              </p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {aiResult ? (
                <span
                  className={`badge ${
                    aiResult.led_status === "RED"
                      ? "danger"
                      : aiResult.led_status === "GREEN"
                        ? "ok"
                        : "warn"
                  }`}
                >
                  {aiResult.led_status === "RED"
                    ? "CẢNH BÁO BỆNH / HƯ HẠI"
                    : aiResult.led_status === "GREEN"
                      ? "XÀ LÁCH KHỎE MẠNH"
                      : "CHƯA RÕ CÂY"}
                </span>
              ) : (
                <span className={`badge ${aiStatus?.ready ? "ok" : aiStatus?.loading ? "warn" : "neutral"}`}>
                  {aiStatus?.ready
                    ? `AI Sẵn sàng (${aiStatus.device?.toUpperCase()})`
                    : aiStatus?.loading
                      ? "Đang nạp model nền..."
                      : "Chế độ nghỉ (0% CPU)"}
                </span>
              )}
              {!aiStatus?.ready && !aiStatus?.loading && backendOnline ? (
                <button type="button" className="ghost-link-btn" onClick={handleWarmupAi}>
                  <Sparkles size={13} /> Nạp sẵn AI
                </button>
              ) : null}
            </div>
          </div>

          {aiError ? (
            <div className="callout warn">
              <div className="callout-title">Lỗi AI Brain</div>
              <div className="callout-desc">{aiError}</div>
            </div>
          ) : null}

          {aiResult ? (
            <>
              <div
                className={`callout ${
                  aiResult.led_status === "RED"
                    ? "danger"
                    : aiResult.led_status === "GREEN"
                      ? "ok"
                      : "warn"
                }`}
                style={{
                  background:
                    aiResult.led_status === "RED"
                      ? "var(--crimson-soft)"
                      : aiResult.led_status === "GREEN"
                        ? "var(--emerald-soft)"
                        : "var(--amber-soft)",
                  borderColor:
                    aiResult.led_status === "RED"
                      ? "var(--crimson-border)"
                      : aiResult.led_status === "GREEN"
                        ? "var(--emerald-border)"
                        : "var(--amber-border)",
                }}
              >
                <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                  {aiResult.led_status === "RED" ? (
                    <ShieldAlert size={19} color="var(--crimson)" style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : (
                    <CheckCircle2 size={19} color="var(--emerald)" style={{ flexShrink: 0, marginTop: 2 }} />
                  )}
                  <div style={{ flex: 1 }}>
                    <div className="callout-title" style={{ marginBottom: 3 }}>
                      {aiResult.summary_vi}
                    </div>
                    <div className="callout-desc">
                      Khuyến nghị: {aiResult.advice_vi} • Tốc độ suy luận:{" "}
                      <strong className="mono-num">{aiResult.inference_ms} ms</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3 thẻ đếm đối tượng từ lettuce_best.pt */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: "var(--emerald-soft)",
                    border: "1px solid var(--emerald-border)",
                  }}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--emerald)" }}>
                    Vegetative (Đang lớn)
                  </div>
                  <div className="mono-num" style={{ fontSize: 24, fontWeight: 900, color: "var(--text-primary)" }}>
                    {aiResult.counts?.Vegetative ?? 0}
                  </div>
                </div>
                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: "var(--sky-soft)",
                    border: "1px solid var(--sky-border)",
                  }}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--sky)" }}>
                    Harvest (Trưởng thành)
                  </div>
                  <div className="mono-num" style={{ fontSize: 24, fontWeight: 900, color: "var(--text-primary)" }}>
                    {aiResult.counts?.Harvest ?? 0}
                  </div>
                </div>
                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: "var(--crimson-soft)",
                    border: "1px solid var(--crimson-border)",
                  }}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--crimson)" }}>
                    Damaged (Hư hại / Bệnh)
                  </div>
                  <div className="mono-num" style={{ fontSize: 24, fontWeight: 900, color: "var(--text-primary)" }}>
                    {aiResult.counts?.Damaged ?? 0}
                  </div>
                </div>
              </div>

              {/* Kết quả phân loại bệnh lá + ảnh gắn khung bounding box */}
              <div style={{ display: "grid", gridTemplateColumns: aiResult.annotated_url ? "1fr 1fr" : "1fr", gap: 12 }}>
                {aiResult.disease ? (
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      background: "var(--bg-subtle)",
                      border: "1px solid var(--border)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 13, fontWeight: 800 }}>Phân loại bệnh lá (YOLOv8-cls)</span>
                      <span className="badge info mono-num">
                        {aiResult.disease.label} • {(aiResult.disease.confidence * 100).toFixed(1)}%
                      </span>
                    </div>
                    {Object.entries(aiResult.disease.probs || {}).map(([clsName, prob]) => {
                      const pct = Math.round(Number(prob || 0) * 100);
                      const barColor =
                        clsName === "healthy"
                          ? "var(--emerald)"
                          : clsName === "Bacterial"
                            ? "var(--crimson)"
                            : "var(--amber)";
                      return (
                        <div key={clsName} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                            <span style={{ fontWeight: 700 }}>
                              {clsName === "healthy"
                                ? "Khỏe mạnh (healthy)"
                                : clsName === "Bacterial"
                                  ? "Nhiễm khuẩn (Bacterial)"
                                  : "Nấm lá (fungal)"}
                            </span>
                            <strong className="mono-num">{pct}%</strong>
                          </div>
                          <div className="progress-track">
                            <div className="progress-fill" style={{ width: `${pct}%`, background: barColor }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {aiResult.annotated_url ? (
                  <div
                    style={{
                      borderRadius: 12,
                      overflow: "hidden",
                      border: "1px solid var(--border)",
                      background: "#0a1711",
                      display: "flex",
                      flexDirection: "column",
                    }}
                  >
                    <img
                      src={`${normalizeBaseUrl(backendUrl)}${aiResult.annotated_url}`}
                      alt="AI Annotated Result"
                      style={{ width: "100%", height: 190, objectFit: "contain", display: "block" }}
                    />
                    <div
                      style={{
                        padding: "6px 10px",
                        fontSize: 11.5,
                        color: "#c8e6d5",
                        display: "flex",
                        justifyContent: "space-between",
                      }}
                    >
                      <span>Ảnh kết quả nhận diện YOLOv8</span>
                      <span className="mono-num">{aiResult.total_objects} khung</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <div className="callout info">
              <div>
                <div className="callout-title">AI Brain đang ở chế độ tiết kiệm CPU (Chờ lệnh quét)</div>
                <div className="callout-desc">
                  Bấm <b>Quét AI Ngay</b> để phân tích khung hình Camera/Webcam hiện tại, bấm{" "}
                  <b>Tải ảnh test AI</b> để thử trên ảnh lá rau có sẵn, hoặc bật <b>Quét tự động</b> bên phải.
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Bảng điều khiển cấu hình hiệu suất AI Brain */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Activity size={18} color="var(--emerald)" />
                <span>Điều Khiển & Hiệu Năng AI</span>
              </div>
              <p className="panel-subtitle">Tối ưu CPU — không làm giật luồng video & điều khiển</p>
            </div>
          </div>

          <div className="equip-list">
            <div className="equip-row">
              <div>
                <div className="equip-name">Quét AI tự động (3 giây/lần)</div>
                <div className="equip-meta">Chạy nền riêng biệt trên Backend Camera</div>
              </div>
              <button
                type="button"
                disabled={aiConfigBusy || !backendOnline}
                className={`filter-pill ${aiStatus?.config?.auto_scan ? "active" : ""}`}
                onClick={() => handleToggleAiConfig({ auto_scan: !aiStatus?.config?.auto_scan })}
              >
                {aiStatus?.config?.auto_scan ? "ĐANG BẬT" : "ĐANG TẮT"}
              </button>
            </div>

            <div className="equip-row">
              <div>
                <div className="equip-name">Vẽ khung AI trên luồng BE</div>
                <div className="equip-meta">Overlay cache &lt; 0.5ms, không tụt FPS</div>
              </div>
              <button
                type="button"
                disabled={aiConfigBusy || !backendOnline}
                className={`filter-pill ${aiStatus?.config?.overlay ? "active" : ""}`}
                onClick={() => handleToggleAiConfig({ overlay: !aiStatus?.config?.overlay })}
              >
                {aiStatus?.config?.overlay ? "BẬT" : "TẮT"}
              </button>
            </div>

            <div className="equip-row">
              <div>
                <div className="equip-name">Tự phun thuốc 5s khi phát hiện bệnh</div>
                <div className="equip-meta">Chỉ kích khi ở chế độ AI + xác nhận 2 lần liên tiếp</div>
              </div>
              <button
                type="button"
                disabled={aiConfigBusy || !backendOnline}
                className={`filter-pill ${aiStatus?.config?.auto_spray ? "active" : ""}`}
                onClick={() => handleToggleAiConfig({ auto_spray: !aiStatus?.config?.auto_spray })}
              >
                {aiStatus?.config?.auto_spray ? "BẬT" : "TẮT"}
              </button>
            </div>
          </div>

          {/* Chỉ số huấn luyện thực tế từ metrics.json & disease_cls_metrics.json */}
          <div
            style={{
              padding: 12,
              borderRadius: 12,
              background: "var(--bg-subtle)",
              border: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 6,
              fontSize: 12,
            }}
          >
            <div style={{ fontWeight: 800, color: "var(--text-primary)" }}>
              Thông số mô hình AI Brain đã huấn luyện:
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--text-secondary)" }}>Detection (lettuce_best.pt)</span>
              <strong className="mono-num">
                P {((aiStatus?.metrics?.detection?.val?.precision ?? 0.8493) * 100).toFixed(1)}% • mAP50{" "}
                {((aiStatus?.metrics?.detection?.val?.mAP50 ?? 0.6107) * 100).toFixed(1)}%
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--text-secondary)" }}>Disease Cls (yolov8n-cls)</span>
              <strong className="mono-num">
                Top-1 {((aiStatus?.metrics?.disease_cls?.val?.top1_accuracy ?? 0.8444) * 100).toFixed(1)}%
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--text-secondary)" }}>Số lượt quét AI trong phiên</span>
              <strong className="mono-num">{aiStatus?.total_scans ?? 0} lượt</strong>
            </div>
          </div>
        </section>
      </div>

      {/* HÀNG 3: NHẬN DIỆN MƯA THUẦN CAMERA + TỰ ĐỘNG ĐÓNG/MỞ MÁI CHE */}
      <div className="grid-8-4">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <CloudRain size={18} color="var(--sky)" />
                <span>Nhận Diện Mưa Qua Camera & Tự Động Đóng/Mở Mái Che</span>
              </div>
              <p className="panel-subtitle">
                Không cần cảm biến mưa • Phù hợp demo ảnh/video mưa & xịt nước trước webcam (
                <code>{rainStatus?.engine === "yolo_cls" ? "YOLOv8-cls" : "OpenCV đa đặc trưng"}</code>)
              </p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span
                className={`badge ${
                  !rainEnabled
                    ? "neutral"
                    : rainStatus?.is_raining
                      ? rainStatus?.skipped_dry_soil && !rainStatus?.closed_by_rain
                        ? "warn"
                        : "info"
                      : (rainStatus?.rain_streak_cnt || 0) > 0
                        ? "warn"
                        : "ok"
                }`}
              >
                {!rainEnabled
                  ? "Đang tắt"
                  : rainStatus?.is_raining
                    ? rainStatus?.skipped_dry_soil && !rainStatus?.closed_by_rain
                      ? "ĐANG MƯA • ĐẤT KHÔ (GIỮ MỞ)"
                      : "ĐANG MƯA • ĐÓNG MÁI 0°"
                    : (rainStatus?.rain_streak_cnt || 0) > 0
                      ? `Đang xác nhận (${rainStatus.rain_streak_cnt}/${rainStatus?.config?.confirm_frames ?? 3})`
                      : "Khô ráo"}
              </span>

              <button
                type="button"
                disabled={rainBusy || !backendOnline}
                className="ghost-link-btn"
                style={{
                  background: "var(--sky-soft)",
                  borderColor: "var(--sky-border)",
                  color: "var(--sky)",
                  fontWeight: 800,
                }}
                onClick={() => handleSimulateRain(true)}
              >
                🌧️ Giả lập Mưa
              </button>

              <button
                type="button"
                disabled={rainBusy || !backendOnline}
                className="ghost-link-btn"
                style={{
                  background: "var(--emerald-soft)",
                  borderColor: "var(--emerald-border)",
                  color: "var(--emerald)",
                  fontWeight: 800,
                }}
                onClick={() => handleSimulateRain(false)}
              >
                🌤️ Tạnh mưa
              </button>

              <button
                type="button"
                disabled={rainBusy || !backendOnline}
                className="ghost-link-btn"
                onClick={handleCheckRainNow}
              >
                <CloudRain size={13} /> {rainBusy ? "Đang quét..." : "Kiểm tra mưa ngay"}
              </button>

              <button
                type="button"
                disabled={rainBusy || !backendOnline}
                className="ghost-link-btn"
                onClick={() => rainFileInputRef.current?.click()}
              >
                <Upload size={13} /> Tải ảnh mưa test
              </button>
              <input
                ref={rainFileInputRef}
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={handleUploadRainImage}
              />
            </div>
          </div>

          {rainError ? (
            <div className="callout warn">
              <div className="callout-title">Lỗi nhận diện mưa</div>
              <div className="callout-desc">{rainError}</div>
            </div>
          ) : null}

          {rainStatus?.shade_action_note ? (
            <div
              className={`callout ${
                rainStatus?.skipped_dry_soil && !rainStatus?.closed_by_rain ? "warn" : "info"
              }`}
            >
              <div>
                <div className="callout-title">Trạng thái tự động mái che khi mưa</div>
                <div className="callout-desc">{rainStatus.shade_action_note}</div>
              </div>
            </div>
          ) : null}

          {rainResult ? (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: rainResult.annotated_url ? "1fr 1fr" : "1fr",
                gap: 12,
              }}
            >
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: "var(--bg-subtle)",
                  border: "1px solid var(--border)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 13, fontWeight: 800 }}>
                    {rainResult.summary_vi}
                  </span>
                  <span className="badge info mono-num">
                    {rainResult.rain_pct}% • {rainResult.inference_ms}ms
                  </span>
                </div>

                {[
                  {
                    label: "Điểm tổng hợp (ngưỡng mưa " + Math.round((rainResult.rain_threshold ?? 0.55) * 100) + "%)",
                    val: rainResult.rain_score ?? 0,
                    color: rainResult.frame_is_raining ? "var(--sky)" : "var(--emerald)",
                  },
                  {
                    label: "Vệt mưa đồng hướng (ảnh/video mưa)",
                    val: rainResult.details?.streak_score ?? 0,
                    color: "#0284c7",
                  },
                  {
                    label: "Chuyển động hạt / tia xịt nước",
                    val: rainResult.details?.motion_score ?? 0,
                    color: "#6366f1",
                  },
                  {
                    label: "Hơi ẩm / mờ kính (xịt sương sát cam)",
                    val: rainResult.details?.droplet_mist_score ?? 0,
                    color: "#0ea5e9",
                  },
                ].map((bar) => {
                  const pct = Math.max(0, Math.min(100, Math.round(Number(bar.val || 0) * 100)));
                  return (
                    <div key={bar.label} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                        <span style={{ fontWeight: 700, color: "var(--text-secondary)" }}>{bar.label}</span>
                        <strong className="mono-num">{pct}%</strong>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${pct}%`, background: bar.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              {rainResult.annotated_url ? (
                <div
                  style={{
                    borderRadius: 12,
                    overflow: "hidden",
                    border: "1px solid var(--border)",
                    background: "#0a1711",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <img
                    src={`${normalizeBaseUrl(backendUrl)}${rainResult.annotated_url}`}
                    alt="Rain Detection Result"
                    style={{ width: "100%", height: 190, objectFit: "contain", display: "block" }}
                  />
                  <div
                    style={{
                      padding: "6px 10px",
                      fontSize: 11.5,
                      color: "#c8e6d5",
                      display: "flex",
                      justifyContent: "space-between",
                    }}
                  >
                    <span>Ảnh kiểm tra mưa ({rainResult.engine})</span>
                    <span className="mono-num">
                      {rainResult.frame_is_raining ? "RAIN" : "DRY"} {rainResult.rain_pct}%
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="callout info">
              <div>
                <div className="callout-title">Sẵn sàng nhận diện mưa qua Camera</div>
                <div className="callout-desc">
                  Bật <b>Nhận diện mưa qua Camera</b> bên phải rồi chiếu ảnh/video mưa hoặc xịt nước trước webcam (hỗ trợ cả{" "}
                  <b>Webcam máy tính</b> lẫn luồng <b>Backend Camera</b>). Độ ẩm đất hiện tại:{" "}
                  <strong className="mono-num">{soil}%</strong>.
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Activity size={18} color="var(--sky)" />
                <span>Cấu Hình Mưa & Mái Che</span>
              </div>
              <p className="panel-subtitle">Đóng 0° khi mưa • Mở 65° khi tạnh • Giữ mở nếu đất quá khô</p>
            </div>
          </div>

          <div className="equip-list">
            <div className="equip-row">
              <div>
                <div className="equip-name">Giám sát mưa qua Camera</div>
                <div className="equip-meta">
                  {mode === "WEBCAM" ? "Tự gửi khung hình từ Webcam Web (~0.65s)" : "Quét nền trực tiếp từ Camera BE (~0.45s)"}
                </div>
              </div>
              <button
                type="button"
                disabled={rainConfigBusy || !backendOnline}
                className={`filter-pill ${rainEnabled ? "active" : ""}`}
                onClick={() => handleToggleRainConfig({ enabled: !rainEnabled })}
              >
                {rainEnabled ? "ĐANG BẬT" : "ĐANG TẮT"}
              </button>
            </div>

            <div className="equip-row">
              <div>
                <div className="equip-name">Tự đóng/mở mái che khi mưa</div>
                <div className="equip-meta">Đóng 0° sau 3 lần xác nhận, mở 65° khi tạnh</div>
              </div>
              <button
                type="button"
                disabled={rainConfigBusy || !backendOnline}
                className={`filter-pill ${rainStatus?.config?.auto_shade !== false ? "active" : ""}`}
                onClick={() =>
                  handleToggleRainConfig({
                    auto_shade: !(rainStatus?.config?.auto_shade !== false),
                  })
                }
              >
                {rainStatus?.config?.auto_shade !== false ? "BẬT" : "TẮT"}
              </button>
            </div>

            <div className="equip-row">
              <div>
                <div className="equip-name">Hiện badge mưa trên luồng BE</div>
                <div className="equip-meta">Hiển thị RAIN / DRY ở góc phải trên video</div>
              </div>
              <button
                type="button"
                disabled={rainConfigBusy || !backendOnline}
                className={`filter-pill ${rainStatus?.config?.overlay !== false ? "active" : ""}`}
                onClick={() =>
                  handleToggleRainConfig({
                    overlay: !(rainStatus?.config?.overlay !== false),
                  })
                }
              >
                {rainStatus?.config?.overlay !== false ? "BẬT" : "TẮT"}
              </button>
            </div>
          </div>

          <div
            style={{
              padding: 12,
              borderRadius: 12,
              background: "var(--bg-subtle)",
              border: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 8,
              fontSize: 12,
            }}
          >
            <div>
              <div style={{ fontWeight: 800, marginBottom: 4 }}>
                Độ nhạy nhận diện mưa:
              </div>
              <div className="filter-bar">
                {[
                  { id: "high", label: "Nhạy (45%)" },
                  { id: "normal", label: "Cân bằng (55%)" },
                  { id: "strict", label: "Chặt (66%)" },
                ].map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={rainConfigBusy || !backendOnline}
                    className={`filter-pill ${(rainStatus?.config?.sensitivity || "normal") === s.id ? "active" : ""}`}
                    onClick={() => handleToggleRainConfig({ sensitivity: s.id })}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 800, marginBottom: 4 }}>
                Giữ mở mái nếu đất dưới{" "}
                <span className="mono-num" style={{ color: "var(--emerald)" }}>
                  {rainStatus?.config?.min_soil_to_close ?? 50}%
                </span>{" "}
                (hứng nước mưa):
              </div>
              <div className="filter-bar">
                {[30, 40, 50, 60].map((v) => (
                  <button
                    key={v}
                    type="button"
                    disabled={rainConfigBusy || !backendOnline}
                    className={`filter-pill ${(rainStatus?.config?.min_soil_to_close ?? 50) === v ? "active" : ""}`}
                    onClick={() => handleToggleRainConfig({ min_soil_to_close: v })}
                  >
                    {v}%
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--text-secondary)" }}>Model YOLOv8-cls mưa</span>
              <strong className="mono-num">
                {rainStatus?.yolo_ready
                  ? "Đang dùng best.pt"
                  : rainStatus?.yolo_weights_present
                    ? "Đã có weights (chờ nạp)"
                    : "Chưa train (dùng OpenCV)"}
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--text-secondary)" }}>Số lượt quét mưa</span>
              <strong className="mono-num">{rainStatus?.total_scans ?? 0} lượt</strong>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
