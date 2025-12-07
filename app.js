/* ---------------------------------------------------------
   ChatBot AI – HIGH LEVEL BOT WITH GOOGLE SEARCH
   PRIVATE AI CHAT (Option 1) – FINAL APP.JS
----------------------------------------------------------*/

import {
  auth,
  signOutUser,
  pushPrivateMessage,
  listenPrivateMessages,
  setTyping,
  listenTyping,
  uploadFile
} from "./firebase.js";

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-auth.js";

/* ---------- GOOGLE CUSTOM SEARCH CONFIG ------------------ */
/* ⚠️ These are YOUR values – they must match Google Console */
const GOOGLE_API_KEY = "AIzaSyCcc7SWmOCwl7K7ctYaSwpJMU7B_BNMDRY";
const GOOGLE_CX = "00959f515b26848b6";

/* ---------- UI refs -------------------------------------- */
const messagesEl   = document.getElementById("messages");
const msgInput     = document.getElementById("msg-input");
const sendBtn      = document.getElementById("send-btn");
const emojiBtn     = document.getElementById("emoji-btn");
const emojiPicker  = document.getElementById("emoji-picker");
const micBtn       = document.getElementById("mic-btn");
const attachBtn    = document.getElementById("attach-btn");
const fileInput    = document.getElementById("fileInput");
const typingEl     = document.getElementById("typing");
const welcomeEl    = document.getElementById("welcome");
const ttsToggle    = document.getElementById("ttsToggle");

const jokeBtn      = document.getElementById("btn-joke");
const factBtn      = document.getElementById("btn-fact");
const weatherCity  = document.getElementById("weatherCity");
const weatherBtn   = document.getElementById("btn-weather");

const btnSignout   = document.getElementById("btn-signout");
const userNameEl   = document.getElementById("current-user-name");
const userEmailEl  = document.getElementById("current-user-email");
const userAvatarEl = document.getElementById("user-avatar");

let currentUser   = null;
let rendered      = new Set();
let typingTimeout = null;
let botBusy       = false;

/* ---------------------------------------------------
   EMOJI PICKER
----------------------------------------------------*/
const EMOJIS = [
  "😀","😁","😂","🤣","😊","🙂","😉","😍","🤔","😴",
  "😢","😡","👍","👎","🎉","🔥","🌟","❤️","🤖","🎧"
];

function buildEmojiPicker() {
  emojiPicker.innerHTML = "";
  EMOJIS.forEach(e => {
    const b = document.createElement("button");
    b.textContent = e;
    b.onclick = () => {
      msgInput.value += e;
      msgInput.focus();
      emojiPicker.style.display = "none";
    };
    emojiPicker.appendChild(b);
  });
}
buildEmojiPicker();

emojiBtn.onclick = (e) => {
  e.stopPropagation();
  emojiPicker.style.display =
    emojiPicker.style.display === "block" ? "none" : "block";
};

document.addEventListener("click", (e) => {
  if (e.target !== emojiBtn && !emojiPicker.contains(e.target)) {
    emojiPicker.style.display = "none";
  }
});

/* ---------------------------------------------------
   FILE ATTACH
----------------------------------------------------*/
attachBtn.onclick = () => fileInput.click();
fileInput.onchange = () => {
  if (fileInput.files.length) {
    msgInput.placeholder = `Selected: ${fileInput.files[0].name}`;
  } else {
    msgInput.placeholder = "Type a message...";
  }
};

/* ---------------------------------------------------
   TYPING INDICATOR
----------------------------------------------------*/
msgInput.oninput = () => {
  if (!currentUser) return;

  setTyping(currentUser.uid, {
    name: currentUser.displayName || "You",
    ts: Date.now()
  });

  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => setTyping(currentUser.uid, null), 2000);
};

/* ---------------------------------------------------
   VOICE RECORDING
----------------------------------------------------*/
let recorder = null, audioChunks = [];

micBtn.onclick = async () => {
  if (!currentUser) return alert("Sign in first");

  if (!recorder) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recorder = new MediaRecorder(stream);
      audioChunks = [];

      recorder.ondataavailable = e => audioChunks.push(e.data);

      recorder.onstop = async () => {
        const blob = new Blob(audioChunks, { type: "audio/webm" });
        const file = new File(
          [blob],
          `voice_${Date.now()}.webm`,
          { type: "audio/webm" }
        );
        const url = await uploadFile(
          `privateUploads/${currentUser.uid}/${file.name}`,
          file
        );

        await sendMessage("[Voice Message]", {
          file: { name: file.name, url }
        });

        recorder = null;
        micBtn.textContent = "🎤";
      };

      recorder.start();
      micBtn.textContent = "⏺";
    } catch {
      alert("Microphone permission required.");
    }
  } else {
    recorder.stop();
  }
};

/* ---------------------------------------------------
   SAFETY FILTERS
----------------------------------------------------*/
function detectFlags(text) {
  const t = text.toLowerCase();
  const abuseWords = [
    "fuck","shit","bitch","asshole","bastard","slut","dick","sex"
  ];
  return {
    abuse: abuseWords.some(w => t.includes(w)),
    spam: /https?:\/\/|www\.|CLICK HERE|BUY NOW/i.test(text)
  };
}

function detectTone(text) {
  const pos = ["good","great","awesome","nice","amazing","happy"];
  const neg = ["bad","sad","angry","terrible","hate"];
  let score = 0;
  const t = text.toLowerCase();
  pos.forEach(p => { if (t.includes(p)) score++; });
  neg.forEach(n => { if (t.includes(n)) score--; });
  return score > 0 ? "positive" : score < 0 ? "negative" : "neutral";
}

/* ---------------------------------------------------
   BOT RESPONSES (LOCAL + GOOGLE)
----------------------------------------------------*/
const JOKES = [
  "Why did the computer crash? Because it had too many windows open.",
  "Why do programmers love dark mode? Because light attracts bugs."
];

const FACTS = [
  "Octopuses have three hearts.",
  "Strawberries are not berries—but bananas are!"
];

/* ---- GOOGLE WEB SEARCH ANSWER -------------------- */
async function answerFromWeb(query) {
  if (!GOOGLE_API_KEY || !GOOGLE_CX) {
    return "Web search is not configured. Ask your developer to add Google API key and CX.";
  }

  const url =
    "https://www.googleapis.com/customsearch/v1" +
    `?key=${encodeURIComponent(GOOGLE_API_KEY)}` +
    `&cx=${encodeURIComponent(GOOGLE_CX)}` +
    `&q=${encodeURIComponent(query)}`;

  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.error("Google search error:", await res.text());
      return "I tried to search on Google but something went wrong.";
    }

    const data = await res.json();
    const items = data.items || [];
    if (!items.length) {
      return "I couldn’t find a clear answer for that. Try asking in a different way.";
    }

    const top = items.slice(0, 3);
    let ans = "Here’s what I found on the web:\n\n";
    top.forEach((it, i) => {
      ans += `${i + 1}. ${it.title}\n${it.snippet}\n\n`;
    });
    ans += "(via Google Search)";
    return ans;
  } catch (e) {
    console.error(e);
    return "Web search failed. Please check your internet connection or try again later.";
  }
}

/* ---- MAIN BOT LOGIC -------------------------------- */
async function generateBotReply(text) {
  const t = text.toLowerCase().trim();

  // Simple greetings / chitchat
  if (t.includes("hi") || t.includes("hello")) {
    return "Hello! How can I assist you?";
  }
  if (t.includes("good morning")) {
    return "Good morning! Hope your day is great 🌞";
  }
  if (t.includes("how are you")) {
    return "I’m doing great! Ready to chat anytime!";
  }

  // Local fun tools
  if (t.includes("joke")) {
    return JOKES[Math.floor(Math.random() * JOKES.length)];
  }
  if (t.includes("fact")) {
    return FACTS[Math.floor(Math.random() * FACTS.length)];
  }

  // Weather via open-meteo
  const wMatch = t.match(/weather in ([a-z ,]+)/i);
  if (wMatch) {
    return await getWeather(wMatch[1]);
  }

  // EVERYTHING ELSE → GOOGLE SEARCH
  return await answerFromWeb(text);
}

/* -------- WEATHER API (Open-Meteo) ----------------- */
async function getWeather(city) {
  try {
    const geo = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        city
      )}&count=1`
    );
    const gj = await geo.json();
    if (!gj.results?.length) return `City not found: ${city}`;

    const loc = gj.results[0];
    const w = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current_weather=true`
    );
    const j = await w.json();
    const c = j.current_weather;

    return `Weather in ${loc.name}: ${c.temperature}°C, wind ${c.windspeed} km/h.`;
  } catch {
    return "Weather service error.";
  }
}

/* TTS */
function speak(text) {
  if ("speechSynthesis" in window) {
    speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  }
}

/* ---------------------------------------------------
   SEND MESSAGE
----------------------------------------------------*/
async function sendMessage(text, extra = {}) {
  if (!currentUser) return;

  const flags = detectFlags(text);
  const tone  = detectTone(text);

  await pushPrivateMessage(currentUser.uid, {
    text,
    fromId:   currentUser.uid,
    fromName: currentUser.displayName || "You",
    ts:       Date.now(),
    isBot:    false,
    flags,
    meta: { tone },
    ...extra
  });

  if (flags.abuse) {
    await pushPrivateMessage(currentUser.uid, {
      text:     "Your message was flagged as abusive.",
      fromId:   "system",
      fromName: "System",
      isBot:    true,
      ts:       Date.now()
    });
    return;
  }

  if (botBusy) return;
  botBusy = true;

  setTimeout(async () => {
    const reply = await generateBotReply(text);
    await pushPrivateMessage(currentUser.uid, {
      text:     reply,
      fromId:   "bot",
      fromName: "AI Assistant",
      isBot:    true,
      ts:       Date.now(),
      meta: { tone: detectTone(reply) }
    });

    if (ttsToggle.checked) speak(reply);
    botBusy = false;
  }, 400 + Math.random() * 500);
}

/* ---------------------------------------------------
   SEND BUTTON
----------------------------------------------------*/
sendBtn.onclick = async () => {
  const t = msgInput.value.trim();
  if (!t && !fileInput.files.length) return;

  let extra = {};
  if (fileInput.files.length) {
    const f   = fileInput.files[0];
    const url = await uploadFile(
      `privateUploads/${currentUser.uid}/${Date.now()}_${f.name}`,
      f
    );
    extra.file = { name: f.name, url };
    fileInput.value = "";
    msgInput.placeholder = "Type a message...";
  }

  await sendMessage(t || "[File Uploaded]", extra);
  msgInput.value = "";
};

msgInput.onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    sendBtn.click();
  }
};

/* ---------------------------------------------------
   LISTEN + RENDER + AUTO SCROLL
----------------------------------------------------*/
function startListening(uid) {
  messagesEl.innerHTML = "";
  rendered.clear();

  listenPrivateMessages(uid, (id, m) => {
    if (!rendered.has(id)) {
      renderMessage(id, m);
      rendered.add(id);
    }
  });

  listenTyping(uid, (v) => {
    typingEl.textContent = v ? `${v.name} is typing...` : "";
  });
}

function renderMessage(id, m) {
  const box = document.createElement("div");
  box.className = "msg";
  if (m.fromId === currentUser.uid) box.classList.add("me");
  if (m.isBot) box.classList.add("bot");
  if (m.flags?.abuse) box.classList.add("highlight-abuse");
  if (m.flags?.spam)  box.classList.add("highlight-spam");

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.textContent =
    `${m.fromName} • ${new Date(m.ts).toLocaleTimeString()} • ${m.meta?.tone || ""}`;

  const body = document.createElement("div");

  if (m.file) {
    const a = document.createElement("a");
    a.href = m.file.url;
    a.textContent = m.file.name;
    a.target = "_blank";
    body.appendChild(a);
  }

  const p = document.createElement("div");
  p.textContent = m.text;
  body.appendChild(p);

  box.appendChild(meta);
  box.appendChild(body);
  messagesEl.appendChild(box);

  // AUTO-SCROLL
  setTimeout(() => {
    messagesEl.scrollTo({
      top: messagesEl.scrollHeight,
      behavior: "smooth"
    });
  }, 30);

  requestAnimationFrame(() => {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  });
}

/* ---------------------------------------------------
   QUICK ACTIONS
----------------------------------------------------*/
jokeBtn.onclick   = () => sendMessage("tell me a joke");
factBtn.onclick   = () => sendMessage("tell me a fact");
weatherBtn.onclick = () => {
  const city = weatherCity.value.trim();
  if (city) sendMessage(`weather in ${city}`);
};

/* ---------------------------------------------------
   SIGN OUT
----------------------------------------------------*/
btnSignout.onclick = async () => {
  await signOutUser();
  window.location.href = "index.html";
};

/* ---------------------------------------------------
   AUTH WATCH
----------------------------------------------------*/
onAuthStateChanged(auth, (user) => {
  currentUser = user;

  if (user) {
    msgInput.disabled = false;
    sendBtn.disabled  = false;

    const name = user.displayName || "User";
    userNameEl.textContent   = name;
    userEmailEl.textContent  = user.email || "";
    userAvatarEl.textContent = (name[0] || "U").toUpperCase();

    welcomeEl.textContent = `Hello ${name}, how can I assist you today?`;

    startListening(user.uid);
  } else {
    window.location.href = "index.html";
  }
});

console.log("Chat app with Google search loaded ✔");