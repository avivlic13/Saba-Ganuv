// Ezra was first built as a Claude artifact, where `claude.use("sample")` reaches the AI.
// On our own server we provide the same function and send requests to POST /api/ai (Gemini).
// Speech output falls back to the phone's own voice and the mic to the browser's speech
// recognition, both already handled inside index.html when tts/dictation are null.
"use strict";
(function () {
  function blobToB64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(",")[1]); };
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  // Phone photos can be 5-10 MB: shrink to 1600 px JPEG before upload.
  function shrink(blob) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () {
        var s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b || blob); }, "image/jpeg", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(blob); };
      img.src = url;
    });
  }

  async function call(input, opts, jsonMode) {
    opts = opts || {};
    var messages = typeof input === "string" ? [{ role: "user", content: input }] : input;
    var images = [];
    for (var i = 0; i < (opts.images || []).length; i++) {
      var b = await shrink(opts.images[i]);
      images.push({ mime: b.type || "image/jpeg", data: await blobToB64(b) });
    }
    var res;
    try {
      res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: messages, images: images, json_mode: jsonMode }),
        signal: opts.signal,
      });
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      throw { code: "network", message: String(e) };
    }
    if (res.status === 429) throw { code: "rate_limited", message: "rate limited" };
    if (!res.ok) throw { code: "error", message: await res.text() };
    return res.json();
  }

  async function sample(input, opts) {
    var r = await call(input, opts, false);
    var text = r.text != null ? r.text : JSON.stringify(r.value);
    if (opts && opts.onText) opts.onText({ text: text, delta: text });
    return { text: text, truncated: false };
  }
  sample.json = async function (input, opts) {
    var r = await call(input, opts, true);
    if (r.value === undefined) throw { code: "bad_json", message: "no JSON in answer", text: r.text };
    return r.value;
  };
  sample.limits = async function () { return { images: true }; };

  window.claude = {
    use: function (name) { return Promise.resolve(name === "sample" ? sample : null); },
  };
})();
