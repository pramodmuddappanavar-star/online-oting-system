const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

loadEnvFiles([".env", "sms.env"]);

const PORT = Number(process.env.PORT || 3000);
const OTP_TTL_MS = 5 * 60 * 1000;
const otpStore = new Map();

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function loadEnvFiles(fileNames) {
  fileNames.forEach((fileName) => {
    const envPath = path.join(__dirname, fileName);
    if (!fs.existsSync(envPath)) return;

    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    lines.forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return;

      const separatorIndex = trimmed.indexOf("=");
      if (separatorIndex === -1) return;

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1).trim();
      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    });
  });
}

function isValidPhone(phone) {
  return /^[6-9]\d{9}$/.test(phone);
}

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(otp) {
  return crypto.createHash("sha256").update(otp).digest("hex");
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...corsHeaders()
  });
  res.end(JSON.stringify(payload));
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024) {
        reject(new Error("Request body too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON."));
      }
    });
    req.on("error", reject);
  });
}

async function sendSms(phone, otp) {
  const provider = (process.env.SMS_PROVIDER || "fast2sms").toLowerCase();

  if (provider === "console") {
    console.log(`Test OTP for ${phone}: ${otp}`);
    return {
      delivery: "console",
      message: "Test OTP generated. It was not sent by SMS because SMS_PROVIDER is set to console.",
      otp
    };
  }

  if (provider === "fast2sms") {
    await sendFast2Sms(phone, otp);
    return {
      delivery: "sms",
      message: "OTP sent successfully to your mobile number."
    };
  }

  if (provider === "generic") {
    await sendGenericSms(phone, otp);
    return {
      delivery: "sms",
      message: "OTP sent successfully to your mobile number."
    };
  }

  throw new Error("Unsupported SMS_PROVIDER. Use fast2sms, generic, or console.");
}

async function sendFast2Sms(phone, otp) {
  const apiKey = process.env.SMS_API_KEY;

  if (!apiKey || apiKey.includes("replace_with") || apiKey.includes("your_real")) {
    throw new Error("SMS_API_KEY is not a real Fast2SMS key. Paste the API key from your Fast2SMS dashboard into sms.env.");
  }

  const params = new URLSearchParams({
    authorization: apiKey,
    route: "otp",
    variables_values: otp,
    numbers: phone
  });

  const response = await fetch(`https://www.fast2sms.com/dev/bulkV2?${params.toString()}`, {
    method: "GET",
    headers: { "cache-control": "no-cache" }
  });

  const text = await response.text();
  let result = {};
  try {
    result = JSON.parse(text);
  } catch {
    result = { message: text };
  }

  if (!response.ok || result.return !== true) {
    const details = result.message || "Check API key, balance, and OTP route settings.";
    throw new Error(`Fast2SMS rejected the OTP request. ${details}`);
  }
}

async function sendGenericSms(phone, otp) {
  const apiUrl = process.env.SMS_API_URL;
  const apiKey = process.env.SMS_API_KEY;
  const sender = process.env.SMS_SENDER_ID || "VOTESP";

  if (!apiUrl || !apiKey || apiUrl.includes("your-sms-provider") || apiKey.includes("replace_with")) {
    throw new Error("SMS service is not configured. Add real SMS_API_URL and SMS_API_KEY in sms.env.");
  }

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      to: `+91${phone}`,
      sender,
      message: `Your VoteSphere OTP is ${otp}. It is valid for 5 minutes.`
    })
  });

  if (!response.ok) {
    throw new Error("SMS provider rejected the OTP request.");
  }
}

async function handleSendOtp(req, res) {
  const { phone } = await readBody(req);
  if (!isValidPhone(phone)) {
    return sendJson(res, 400, { message: "Enter a valid 10-digit Indian mobile number." });
  }

  const otp = generateOtp();
  const smsResult = await sendSms(phone, otp);

  otpStore.set(phone, {
    hash: hashOtp(otp),
    expiresAt: Date.now() + OTP_TTL_MS,
    attempts: 0
  });

  return sendJson(res, 200, smsResult);
}

async function handleVerifyOtp(req, res) {
  const { phone, otp } = await readBody(req);
  const record = otpStore.get(phone);

  if (!isValidPhone(phone) || !/^\d{6}$/.test(String(otp || ""))) {
    return sendJson(res, 400, { message: "Invalid OTP request." });
  }

  if (!record || record.expiresAt < Date.now()) {
    otpStore.delete(phone);
    return sendJson(res, 400, { message: "OTP expired. Please request a new OTP." });
  }

  record.attempts += 1;
  if (record.attempts > 5) {
    otpStore.delete(phone);
    return sendJson(res, 429, { message: "Too many attempts. Please request a new OTP." });
  }

  if (record.hash !== hashOtp(String(otp))) {
    return sendJson(res, 400, { message: "Incorrect OTP. Please try again." });
  }

  otpStore.delete(phone);
  return sendJson(res, 200, { message: "OTP verified successfully." });
}

function serveStatic(req, res) {
  const urlPath = req.url === "/" ? "/index.html" : decodeURIComponent(req.url.split("?")[0]);
  const root = path.resolve(__dirname);
  const filePath = path.resolve(root, `.${urlPath}`);

  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    res.writeHead(403, corsHeaders());
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, corsHeaders());
      res.end("Not found");
      return;
    }

    const ext = path.extname(filePath);
    res.writeHead(200, {
      "Content-Type": contentTypes[ext] || "application/octet-stream",
      ...corsHeaders()
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const route = req.url.split("?")[0];

    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders());
      res.end();
      return;
    }

    if (req.method === "POST" && route === "/api/send-otp") {
      await handleSendOtp(req, res);
      return;
    }

    if (req.method === "POST" && route === "/api/verify-otp") {
      await handleVerifyOtp(req, res);
      return;
    }

    if (route.startsWith("/api/")) {
      sendJson(res, 404, { message: "API route not found." });
      return;
    }

    if (req.method === "GET") {
      serveStatic(req, res);
      return;
    }

    sendJson(res, 405, { message: "Method not allowed." });
  } catch (error) {
    sendJson(res, 500, { message: error.message || "Server error." });
  }
});

server.listen(PORT, () => {
  console.log(`VoteSphere running at http://localhost:${PORT}`);
});
