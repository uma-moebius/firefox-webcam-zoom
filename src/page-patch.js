(() => {
  'use strict';

  const TAG = 'webcam-zoom';
  const LOG_PREFIX = '[Webcam Zoom]';
  const MIN_ZOOM = 1;
  const MAX_ZOOM = 5;
  const OUTPUT_FPS = 30;
  const MAX_OUTPUT_SIDE = 1920;
  const CONFIG_TIMEOUT_MS = 1000;
  const VIDEO_READY_TIMEOUT_MS = 4000;
  const WATCHDOG_INTERVAL_MS = 200;
  const REDRAW_THRESHOLD_MS = 150;
  const UNMANAGED_POLL_MS = 500;
  const TICKER_SOURCE = 'setInterval(() => postMessage(0), 30);';
  const TICKER_VISIBLE_GAP_MS = 100;
  const OFFSCREEN_STYLE =
    'position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
  const SOURCE_ATTR = 'data-webcam-zoom-source';
  // Aspect values and ratio logic are duplicated between isolated-world settings.js
  // (source of truth) and MAIN-world page-patch.js; keep them in sync.
  const ASPECT_VALUES = ['source', '16:9', '4:3', '1:1', '9:16'];
  const FALLBACK_CONFIG = Object.freeze({
    zoom: 1,
    cx: 0.5,
    cy: 0.5,
    mirror: false,
    aspect: 'source',
  });

  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') return;

  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  const num = (value, fallback) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const post = (message) => window.postMessage({ [TAG]: message }, location.origin);

  function safeStop(track) {
    if (!track) return;
    try {
      track.stop();
    } catch (error) {
      // already stopped
    }
  }

  function requestsVideo(constraints) {
    return !!constraints && constraints.video !== undefined && constraints.video !== false;
  }

  function aspectRatioValue(aspect, sourceAspect) {
    switch (aspect) {
      case '16:9':
        return 16 / 9;
      case '4:3':
        return 4 / 3;
      case '1:1':
        return 1;
      case '9:16':
        return 9 / 16;
      default:
        return sourceAspect;
    }
  }

  function normalizeConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const zoom = clamp(num(src.zoom, 1), MIN_ZOOM, MAX_ZOOM);
    const aspect = ASPECT_VALUES.includes(src.aspect) ? src.aspect : 'source';
    return {
      enabled: !!src.enabled,
      zoom,
      cx: clamp(num(src.cx, 0.5), 0, 1),
      cy: clamp(num(src.cy, 0.5), 0, 1),
      mirror: !!src.mirror,
      aspect,
    };
  }

  let config = null;
  let configWaiters = [];

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const message = event.data && event.data[TAG];
    if (!message || typeof message !== 'object') return;
    if (message.type === 'config') {
      config = normalizeConfig(message.config);
      const waiters = configWaiters;
      configWaiters = [];
      for (const resolve of waiters) resolve();
    } else if (message.type === 'status-request') {
      publishStatus(true);
    }
  });

  async function waitForConfig() {
    if (config) return config;
    post({ type: 'need-config' });
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, CONFIG_TIMEOUT_MS);
      configWaiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    return config;
  }

  function outputSize(sourceWidth, sourceHeight, aspect) {
    const sourceAspect = sourceWidth / sourceHeight;
    const ratio = aspectRatioValue(aspect, sourceAspect);
    let cropWidth;
    let cropHeight;
    if (ratio === sourceAspect) {
      cropWidth = sourceWidth;
      cropHeight = sourceHeight;
    } else if (ratio > sourceAspect) {
      cropWidth = sourceWidth;
      cropHeight = sourceWidth / ratio;
    } else {
      cropWidth = sourceHeight * ratio;
      cropHeight = sourceHeight;
    }
    const scale = Math.min(1, MAX_OUTPUT_SIDE / Math.max(cropWidth, cropHeight));
    return {
      width: Math.max(2, Math.round((cropWidth * scale) / 2) * 2),
      height: Math.max(2, Math.round((cropHeight * scale) / 2) * 2),
    };
  }

  function waitForVideoSize(video, timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(poll);
        video.removeEventListener('loadedmetadata', check);
        video.removeEventListener('error', onError);
        resolve(ok);
      };
      const check = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) finish(true);
      };
      const onError = () => finish(false);
      const timer = setTimeout(() => finish(false), timeoutMs);
      const poll = setInterval(check, 50);
      video.addEventListener('loadedmetadata', check);
      video.addEventListener('error', onError);
      check();
    });
  }

  const processors = new Set();
  let activeProcessor = null;
  let tickerWorker = null;
  let tickerFailed = false;

  const unmanagedTracks = new Set();
  let unmanagedPollId = null;
  let publishedStatus = null;

  function pruneUnmanagedTracks() {
    for (const track of unmanagedTracks) {
      if (track.readyState !== 'live') unmanagedTracks.delete(track);
    }
  }

  function publishStatus(force = false) {
    pruneUnmanagedTracks();
    const status = {
      active: processors.size > 0,
      rawCameraActive: unmanagedTracks.size > 0,
    };
    if (
      !force &&
      publishedStatus &&
      status.active === publishedStatus.active &&
      status.rawCameraActive === publishedStatus.rawCameraActive
    ) {
      return;
    }
    publishedStatus = status;
    post({ type: 'status', active: status.active, rawCameraActive: status.rawCameraActive });
  }

  function stopUnmanagedPoll() {
    if (unmanagedPollId === null) return;
    clearInterval(unmanagedPollId);
    unmanagedPollId = null;
  }

  function pollUnmanagedTracks() {
    publishStatus();
    if (!unmanagedTracks.size) stopUnmanagedPoll();
  }

  function trackUnmanagedTrack(track) {
    if (!track || unmanagedTracks.has(track)) return;
    unmanagedTracks.add(track);
    const onEnded = () => {
      track.removeEventListener('ended', onEnded);
      unmanagedTracks.delete(track);
      publishStatus();
      if (!unmanagedTracks.size) stopUnmanagedPoll();
    };
    track.addEventListener('ended', onEnded);
    if (unmanagedPollId === null) unmanagedPollId = setInterval(pollUnmanagedTracks, UNMANAGED_POLL_MS);
    publishStatus();
  }

  function trackRawStream(stream) {
    for (const track of stream.getVideoTracks()) trackUnmanagedTrack(track);
    return stream;
  }

  function onTickerTick() {
    const now = performance.now();
    const hidden = document.hidden;
    for (const processor of processors) {
      if (processor.stopped) continue;
      if (hidden || now - processor.lastDraw > TICKER_VISIBLE_GAP_MS) processor.draw();
    }
  }

  function failTicker(worker) {
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      try {
        worker.terminate();
      } catch (error) {
        // ignore
      }
    }
    if (tickerWorker === worker) tickerWorker = null;
    if (tickerFailed) return;
    tickerFailed = true;
    console.warn(`${LOG_PREFIX} background ticker unavailable; using the timer fallback.`);
  }

  function startTicker() {
    if (tickerWorker || tickerFailed) return;
    let url = null;
    let worker = null;
    try {
      url = URL.createObjectURL(new Blob([TICKER_SOURCE], { type: 'text/javascript' }));
      worker = new Worker(url);
    } catch (error) {
      failTicker(null);
      return;
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
    tickerWorker = worker;
    worker.onmessage = onTickerTick;
    worker.onerror = () => failTicker(worker);
  }

  function stopTicker() {
    const worker = tickerWorker;
    if (!worker) return;
    tickerWorker = null;
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
  }

  function activate(processor) {
    if (activeProcessor === processor) return;
    if (activeProcessor) {
      activeProcessor.video.removeAttribute(SOURCE_ATTR);
    }
    activeProcessor = processor;
    if (processor) {
      processor.video.setAttribute(SOURCE_ATTR, '');
    }
  }

  function unregisterProcessor(processor) {
    processors.delete(processor);
    if (!processors.size) stopTicker();
    publishStatus();
    if (activeProcessor !== processor) return;
    activate(null);
    const remaining = Array.from(processors);
    if (remaining.length) activate(remaining[remaining.length - 1]);
  }

  class CameraProcessor {
    static async create(cameraStream) {
      const cameraVideoTrack = cameraStream.getVideoTracks()[0];
      if (!cameraVideoTrack) return null;

      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      video.setAttribute('aria-hidden', 'true');
      video.style.cssText = OFFSCREEN_STYLE;
      video.srcObject = cameraStream;
      document.documentElement.appendChild(video);
      video.play().catch(() => {});

      let canvas = null;
      let outTrack = null;
      try {
        if (!(await waitForVideoSize(video, VIDEO_READY_TIMEOUT_MS))) {
          throw new Error('camera did not produce frames');
        }
        const size = outputSize(
          video.videoWidth,
          video.videoHeight,
          (config || FALLBACK_CONFIG).aspect,
        );

        canvas = document.createElement('canvas');
        canvas.width = size.width;
        canvas.height = size.height;
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText = OFFSCREEN_STYLE;
        document.documentElement.appendChild(canvas);

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('2d canvas is unavailable');

        outTrack = canvas.captureStream(OUTPUT_FPS).getVideoTracks()[0];
        if (!outTrack) throw new Error('canvas capture produced no video track');

        return new CameraProcessor({
          cameraStream,
          cameraVideoTrack,
          video,
          canvas,
          ctx,
          outTrack,
          outWidth: size.width,
          outHeight: size.height,
        });
      } catch (error) {
        safeStop(outTrack);
        try {
          video.pause();
        } catch (pauseError) {
          // ignore
        }
        video.srcObject = null;
        video.remove();
        if (canvas) canvas.remove();
        throw error;
      }
    }

    constructor(options) {
      Object.assign(this, options);
      this.stopped = false;
      this.lastDraw = 0;
      this.rvfcId = null;
      this.rafId = null;
      this.watchdogId = null;
      this.onOutTrackEnded = () => this.stop();
      this.onCameraEnded = () => this.stop();
    }

    start() {
      this.outTrack.addEventListener('ended', this.onOutTrackEnded);
      this.cameraVideoTrack.addEventListener('ended', this.onCameraEnded);
      processors.add(this);
      startTicker();
      activate(this);
      publishStatus();
      this.draw();
      this.startDrawLoop();
    }

    draw() {
      if (this.stopped) return;
      const { video, ctx } = this;
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

      const cfg = config || FALLBACK_CONFIG;
      const sourceWidth = video.videoWidth;
      const sourceHeight = video.videoHeight;
      const size = outputSize(sourceWidth, sourceHeight, cfg.aspect);
      if (size.width !== this.outWidth || size.height !== this.outHeight) {
        this.canvas.width = size.width;
        this.canvas.height = size.height;
        this.outWidth = size.width;
        this.outHeight = size.height;
      }

      const sourceAspect = sourceWidth / sourceHeight;
      const ratio = aspectRatioValue(cfg.aspect, sourceAspect);
      let width;
      let height;
      if (ratio >= sourceAspect) {
        width = 1 / cfg.zoom;
        height = sourceAspect / (ratio * cfg.zoom);
      } else {
        height = 1 / cfg.zoom;
        width = ratio / (sourceAspect * cfg.zoom);
      }
      const cx = clamp(cfg.cx, width / 2, 1 - width / 2);
      const cy = clamp(cfg.cy, height / 2, 1 - height / 2);
      const sx = (cx - width / 2) * sourceWidth;
      const sy = (cy - height / 2) * sourceHeight;
      const cropWidth = width * sourceWidth;
      const cropHeight = height * sourceHeight;

      ctx.save();
      if (cfg.mirror) {
        ctx.translate(this.outWidth, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, sx, sy, cropWidth, cropHeight, 0, 0, this.outWidth, this.outHeight);
      ctx.restore();
      this.lastDraw = performance.now();
    }

    startDrawLoop() {
      const hasFrameCallback = typeof this.video.requestVideoFrameCallback === 'function';
      const onFrame = () => {
        if (this.stopped) return;
        this.draw();
        if (hasFrameCallback) {
          this.rvfcId = this.video.requestVideoFrameCallback(onFrame);
        } else {
          this.rafId = requestAnimationFrame(onFrame);
        }
      };
      if (hasFrameCallback) {
        this.rvfcId = this.video.requestVideoFrameCallback(onFrame);
      } else {
        this.rafId = requestAnimationFrame(onFrame);
      }

      // requestVideoFrameCallback can stall in background tabs, and a track
      // stopped by the page does not fire 'ended'. The timer covers both.
      this.watchdogId = setInterval(() => {
        if (this.stopped) return;
        if (this.outTrack.readyState !== 'live') {
          this.stop();
          return;
        }
        if (performance.now() - this.lastDraw > REDRAW_THRESHOLD_MS) this.draw();
      }, WATCHDOG_INTERVAL_MS);
    }

    stop() {
      if (this.stopped) return;
      this.stopped = true;
      clearInterval(this.watchdogId);
      if (this.rvfcId !== null && typeof this.video.cancelVideoFrameCallback === 'function') {
        this.video.cancelVideoFrameCallback(this.rvfcId);
      }
      if (this.rafId !== null) cancelAnimationFrame(this.rafId);

      this.outTrack.removeEventListener('ended', this.onOutTrackEnded);
      this.cameraVideoTrack.removeEventListener('ended', this.onCameraEnded);
      safeStop(this.outTrack);
      if (this.cameraVideoTrack.readyState === 'live') safeStop(this.cameraVideoTrack);
      try {
        this.video.pause();
      } catch (error) {
        // ignore
      }
      this.video.srcObject = null;
      this.video.remove();
      this.canvas.remove();
      unregisterProcessor(this);
    }
  }

  const nativeGetUserMedia = mediaDevices.getUserMedia.bind(mediaDevices);

  mediaDevices.getUserMedia = async function getUserMedia(constraints) {
    if (!requestsVideo(constraints)) return nativeGetUserMedia(constraints);

    const cfg = await waitForConfig();
    if (!cfg || !cfg.enabled) return trackRawStream(await nativeGetUserMedia(constraints));

    const cameraStream = await nativeGetUserMedia(constraints);
    let processor;
    try {
      processor = await CameraProcessor.create(cameraStream);
    } catch (error) {
      console.warn(`${LOG_PREFIX} processing failed; using the camera directly.`, error);
      return trackRawStream(cameraStream);
    }
    if (!processor) return trackRawStream(cameraStream);

    processor.start();
    const output = new MediaStream();
    output.addTrack(processor.outTrack);
    for (const audioTrack of cameraStream.getAudioTracks()) output.addTrack(audioTrack);
    return output;
  };
})();
