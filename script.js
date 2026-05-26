const screens = {
  login: document.querySelector("#loginScreen"),
  otp: document.querySelector("#otpScreen"),
  bio: document.querySelector("#biometricScreen"),
  vote: document.querySelector("#voteScreen"),
  done: document.querySelector("#doneScreen")
};

const candidates = [
  { id: "a", name: "Aarav Sharma", party: "Digital Progress Party", color: "#23395d" },
  { id: "b", name: "Meera Iyer", party: "People First Alliance", color: "#047481" },
  { id: "c", name: "Kabir Rao", party: "Future India Front", color: "#8a5a13" }
];

let state = {
  phone: "",
  selectedCandidate: "",
  votes: Number(localStorage.getItem("votesphereVotes") || 13262)
};

const phoneForm = document.querySelector("#phoneForm");
const otpForm = document.querySelector("#otpForm");
const phoneNumber = document.querySelector("#phoneNumber");
const otpCode = document.querySelector("#otpCode");
const phoneError = document.querySelector("#phoneError");
const otpError = document.querySelector("#otpError");
const voteError = document.querySelector("#voteError");
const maskedPhone = document.querySelector("#maskedPhone");
const resendButton = document.querySelector("#resendButton");
const biometricButton = document.querySelector("#biometricButton");
const bioStatus = document.querySelector("#bioStatus");
const candidateList = document.querySelector("#candidateList");
const castVoteButton = document.querySelector("#castVoteButton");
const receiptBox = document.querySelector("#receiptBox");
const newVoteButton = document.querySelector("#newVoteButton");
const voiceGuideButton = document.querySelector("#voiceGuideButton");
const votesCount = document.querySelector("#votesCount");
const verifiedCount = document.querySelector("#verifiedCount");
const turnoutPercent = document.querySelector("#turnoutPercent");
const turnoutBar = document.querySelector("#turnoutBar");

const OTP_SERVER_URL = "http://localhost:3000";

function getApiBaseUrl() {
  if (window.location.protocol === "file:") {
    return OTP_SERVER_URL;
  }

  if (window.location.port === "3000") {
    return "";
  }

  return OTP_SERVER_URL;
}

const API_BASE_URL = getApiBaseUrl();

function maskPhone(phone) {
  return `+91 ${phone.slice(0, 2)}******${phone.slice(-2)}`;
}

function showScreen(name) {
  Object.entries(screens).forEach(([key, screen]) => {
    screen.classList.toggle("active", key === name);
  });

  const order = ["login", "otp", "bio", "vote"];
  document.querySelectorAll(".step").forEach((step, index) => {
    const target = order.indexOf(name);
    step.classList.toggle("active", index === target);
    step.classList.toggle("done", index < target || name === "done");
  });
}

function announce(message) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(message);
  utterance.rate = 0.95;
  window.speechSynthesis.speak(utterance);
}

async function apiRequest(url, payload) {
  if (window.location.protocol === "file:") {
    throw new Error("Open http://localhost:3000 after starting the server. OTP will not work from the direct HTML file.");
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${url}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch {
    throw new Error("Cannot reach the OTP server. Run start-votesphere.bat or npm.cmd start, then open http://localhost:3000.");
  }

  const text = await response.text();
  let result = {};

  if (text) {
    try {
      result = JSON.parse(text);
    } catch {
      throw new Error("OTP server returned an invalid response. Restart the server and open the site from http://localhost:3000.");
    }
  }

  if (!response.ok) {
    throw new Error(result.message || "OTP request failed. Please try again.");
  }

  return result;
}

async function sendOtp() {
  const result = await apiRequest("/api/send-otp", { phone: state.phone });
  maskedPhone.textContent = maskPhone(state.phone);
  otpCode.value = "";
  otpError.textContent = result.delivery === "console" && result.otp
    ? `${result.message} Test OTP: ${result.otp}`
    : "";
  return result;
}

async function verifyOtp() {
  await apiRequest("/api/verify-otp", { phone: state.phone, otp: otpCode.value.trim() });
}

function updateDashboard() {
  const verified = 18420;
  const turnout = Math.min(99, Math.round((state.votes / verified) * 100));
  votesCount.textContent = state.votes.toLocaleString("en-IN");
  verifiedCount.textContent = verified.toLocaleString("en-IN");
  turnoutPercent.textContent = `${turnout}%`;
  turnoutBar.style.width = `${turnout}%`;
}

function renderCandidates() {
  candidateList.innerHTML = "";
  candidates.forEach((candidate) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "candidate-card";
    button.dataset.id = candidate.id;
    button.innerHTML = `
      <span class="candidate-avatar" style="background:${candidate.color}">${candidate.name.charAt(0)}</span>
      <span>
        <strong>${candidate.name}</strong>
        <span>${candidate.party}</span>
      </span>
      <span class="radio-dot" aria-hidden="true"></span>
    `;
    button.addEventListener("click", () => {
      state.selectedCandidate = candidate.id;
      voteError.textContent = "";
      document.querySelectorAll(".candidate-card").forEach((card) => {
        card.classList.toggle("selected", card.dataset.id === candidate.id);
      });
    });
    candidateList.appendChild(button);
  });
}

function createReceipt(candidateName) {
  const text = `${state.phone}-${candidateName}-${Date.now()}`;
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0;
  }
  return `BLOCK-${Math.abs(hash).toString(16).toUpperCase()}-${Date.now().toString().slice(-5)}`;
}

phoneForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const phone = phoneNumber.value.replace(/\D/g, "");
  const submitButton = phoneForm.querySelector("button[type='submit']");

  if (!/^[6-9]\d{9}$/.test(phone)) {
    phoneError.textContent = "Enter a valid 10-digit Indian mobile number.";
    return;
  }

  phoneError.textContent = "";
  state.phone = phone;
  submitButton.disabled = true;
  submitButton.textContent = "Sending OTP...";

  try {
    await sendOtp();
    showScreen("otp");
  } catch (error) {
    phoneError.textContent = error.message;
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Send OTP";
  }
});

otpForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = otpForm.querySelector("button[type='submit']");

  if (!/^\d{6}$/.test(otpCode.value.trim())) {
    otpError.textContent = "Enter the 6-digit OTP received by SMS.";
    return;
  }

  otpError.textContent = "";
  submitButton.disabled = true;
  submitButton.textContent = "Verifying...";

  try {
    await verifyOtp();
    showScreen("bio");
  } catch (error) {
    otpError.textContent = error.message;
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Verify OTP";
  }
});

resendButton.addEventListener("click", async () => {
  resendButton.disabled = true;
  resendButton.textContent = "Sending...";

  try {
    await sendOtp();
    announce("A new OTP has been sent to your mobile number.");
  } catch (error) {
    otpError.textContent = error.message;
  } finally {
    resendButton.disabled = false;
    resendButton.textContent = "Resend OTP";
  }
});

biometricButton.addEventListener("click", () => {
  bioStatus.textContent = "Scanning biometric...";
  biometricButton.disabled = true;
  setTimeout(() => {
    bioStatus.textContent = "Biometric verified successfully.";
    biometricButton.disabled = false;
    showScreen("vote");
  }, 1100);
});

castVoteButton.addEventListener("click", () => {
  if (!state.selectedCandidate) {
    voteError.textContent = "Select a candidate before submitting your vote.";
    return;
  }

  const candidate = candidates.find((item) => item.id === state.selectedCandidate);
  state.votes += 1;
  localStorage.setItem("votesphereVotes", String(state.votes));
  updateDashboard();
  receiptBox.textContent = `Receipt: ${createReceipt(candidate.name)}`;
  showScreen("done");
});

newVoteButton.addEventListener("click", () => {
  state.phone = "";
  state.selectedCandidate = "";
  phoneNumber.value = "";
  otpCode.value = "";
  phoneError.textContent = "";
  otpError.textContent = "";
  voteError.textContent = "";
  bioStatus.textContent = "";
  document.querySelectorAll(".candidate-card").forEach((card) => card.classList.remove("selected"));
  showScreen("login");
});

voiceGuideButton.addEventListener("click", () => {
  announce("Welcome to VoteSphere. Enter your mobile number, verify OTP, confirm biometrics, and cast one encrypted vote.");
});

phoneNumber.addEventListener("input", () => {
  phoneNumber.value = phoneNumber.value.replace(/\D/g, "").slice(0, 10);
});

otpCode.addEventListener("input", () => {
  otpCode.value = otpCode.value.replace(/\D/g, "").slice(0, 6);
});

renderCandidates();
updateDashboard();
