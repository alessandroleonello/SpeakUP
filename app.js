/* =====================================================================
   SpeakUp — app.js
   Lógica principal: autenticação, seleção de tema/modo, conversa com IA
   (com fallback entre provedores), reconhecimento/síntese de voz e
   persistência no Firestore.
   ===================================================================== */

/* ---------- Service Worker (PWA) ---------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then((reg) => console.log('Service Worker registrado com sucesso:', reg.scope))
      .catch((err) => console.error('Erro ao registrar Service Worker:', err));
  });
}

/* ---------- Firebase init ---------- */
firebase.initializeApp(FIREBASE_CONFIG);
const auth = firebase.auth();
const db = firebase.firestore();

/* ---------- Temas pré-selecionados ---------- */
const TOPICS = [
  { id: 'travel',     name: 'Viagem e Turismo',
    seed: 'You are a friendly local tour guide. Help the student plan their day, suggest places to visit and give directions.' },
  { id: 'job',        name: 'Entrevista de Emprego',
    seed: 'You are a hiring manager conducting a friendly but professional job interview for a marketing assistant position.' },
  { id: 'restaurant', name: 'No Restaurante',
    seed: 'You are a waiter at a cozy restaurant. Greet the customer, recommend dishes and take their order.' },
  { id: 'shopping',   name: 'Fazendo Compras',
    seed: 'You are a shop assistant in a clothing store helping a customer find the right size and style.' },
  { id: 'smalltalk',  name: 'Conhecendo Pessoas',
    seed: 'You are meeting the student for the first time at a friend\'s party. Make small talk and get to know them.' },
  { id: 'meeting',    name: 'Reunião de Trabalho',
    seed: 'You are a coworker discussing the progress of a shared project with the student during a work meeting.' },
  { id: 'airport',    name: 'No Aeroporto',
    seed: 'You are an airline check-in agent helping the student check in for their flight and answering questions.' },
  { id: 'doctor',     name: 'Consulta Médica',
    seed: 'You are a doctor asking the student about their symptoms during a routine check-up.' },
];

/* ---------- Ícones Lineart SVG para os Temas ---------- */
const TOPIC_ICONS = {
  travel: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/></svg>`,
  job: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>`,
  restaurant: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8z"/></svg>`,
  shopping: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`,
  smalltalk: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>`,
  meeting: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  airport: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M17.8 19.2L16 11l3.5-3.5C20 7 21 7 21.5 7.5s.5 1.5 0 2L18 13l-2.5 5.5-2 .5-1.5-4-3.5 3.5H5.8l-2-2 3.5-3.5V6.8l3.5-3.5c.5-.5 1.5-.5 2 0s.5 1.5 0 2L9 9l8.2 8.2.6 2z"/></svg>`,
  doctor: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`
};

const RANDOM_SEED = 'Surprise the student by initiating a discussion about a random, engaging, and creative topic of your choice. You can either introduce a creative role-play scenario (avoiding typical ones like restaurants or airports) or ask a thought-provoking, open-ended question about life, technology, travel, hobbies, or future goals. Act as an active conversation partner, be highly creative, and make sure to start the conversation with an open question to encourage them to speak.';

const TRANSLATOR_TOPIC = {
  id: 'translator',
  name: 'Tradutor Inglês ➜ Português',
  seed: 'translator'
};

const LEVEL_LABEL = {
  iniciante: 'Beginner level (A1-A2, use extremely simple vocabulary, basic grammar, and very short sentences)',
  intermediario: 'Intermediate level (B1-B2, use common everyday vocabulary, clear phrasing, and moderately short sentences)',
  avancado: 'Advanced level (C1-C2, use natural native vocabulary, idiomatic expressions, and standard conversational complexity)'
};

/* ---------- Estado ---------- */
const state = {
  user: null,
  activity: 'chat',   // 'chat' | 'translator'
  translatorDirection: 'en-pt', // 'en-pt' | 'pt-en'
  mode: 'unified',
  level: 'iniciante',
  topic: null,
  conversationId: null,
  messages: [],       // { role: 'user'|'model', content, feedback_pt? }
  audioOn: true,
  readOnly: false,
  recognizing: false,
  aiConfig: null,     // { provider, model, apiKey }
  pendingAiTurn: null,
  pendingUserText: null,
  correctionsShown: 0,
  currentSpeakingText: null,
  currentSpeakingCharIndex: 0,
  currentSpeakingButton: null,
  audioSpeed: 'normal', // 'normal' | 'slow' | 'fast'
  currentUtterance: null,
  disagreementText: null,
};

// Pré-carrega vozes do speechSynthesis
if ('speechSynthesis' in window) {
  speechSynthesis.getVoices();
  speechSynthesis.onvoiceschanged = () => {
    speechSynthesis.getVoices();
  };
}

/* ---------- Refs DOM ---------- */
const $ = (id) => document.getElementById(id);
const screens = {
  loading: $('screen-loading'), login: $('screen-login'), home: $('screen-home'),
  chat: $('screen-chat'), history: $('screen-history'), profile: $('screen-profile'),
};
function showScreen(name){
  Object.values(screens).forEach(s => s.classList.add('hidden'));
  screens[name].classList.remove('hidden');
}

/* ---------- Autenticação ---------- */
$('btn-google-login').addEventListener('click', () => {
  const provider = new firebase.auth.GoogleAuthProvider();
  auth.signInWithPopup(provider).catch((err) => {
    console.error(err);
    alert('Não foi possível entrar. Tente novamente.\n' + err.message);
  });
});

$('btn-signout').addEventListener('click', () => auth.signOut());

auth.onAuthStateChanged(async (user) => {
  if (user) {
    state.user = user;
    $('user-avatar').src = user.photoURL || '';
    $('profile-avatar').src = user.photoURL || '';
    $('profile-name').textContent = user.displayName || '';
    $('profile-email').textContent = user.email || '';
    $('greeting-text').textContent = `Olá, ${(user.displayName || '').split(' ')[0]}!`;

    await ensureUserDoc(user);
    await loadAiConfig(user);
    renderTopics();
    showScreen('home');
  } else {
    state.user = null;
    showScreen('login');
  }
});

async function ensureUserDoc(user){
  const ref = db.collection('users').doc(user.uid);
  const snap = await ref.get();
  if (!snap.exists){
    await ref.set({
      displayName: user.displayName, email: user.email, photoURL: user.photoURL,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      stats: { totalConversations: 0, totalMessages: 0 },
    });
  }
}

showScreen('loading');

/* ---------- Home: nível e temas ---------- */
$('level-select').addEventListener('change', (e) => state.level = e.target.value);

// Alternância de Atividade: Conversação vs Tradutor
document.querySelectorAll('#activity-segmented .segmented-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#activity-segmented .segmented-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.activity = btn.dataset.activity;
    updateHomeActivityUI();
  });
});

function updateHomeActivityUI(){
  const isChat = state.activity === 'chat';
  
  // Ocultar/exibir elementos do chat de conversação
  $('level-picker-container').classList.toggle('hidden', !isChat);
  $('btn-random-topic').classList.toggle('hidden', !isChat);
  $('topics-section').classList.toggle('hidden', !isChat);
  
  // Exibir/ocultar a seção de setup do tradutor
  $('translator-setup-section').classList.toggle('hidden', isChat);
}

// Inicializar botão de início do tradutor
$('btn-start-translator').addEventListener('click', () => {
  startConversation(TRANSLATOR_TOPIC);
});

// Alternar direção do tradutor ao clicar no badge
$('chat-level-badge').addEventListener('click', () => {
  if (state.topic && state.topic.id === 'translator' && !state.readOnly) {
    state.translatorDirection = state.translatorDirection === 'en-pt' ? 'pt-en' : 'en-pt';
    updateTranslatorDirectionUI();
  }
});

function updateTranslatorDirectionUI() {
  const isEnToPt = state.translatorDirection === 'en-pt';
  
  // Atualiza o texto do badge
  $('chat-level-badge').textContent = isEnToPt ? 'Inglês ➜ Português' : 'Português ➜ Inglês';
  
  // Atualiza o placeholder do input
  $('text-input').placeholder = isEnToPt 
    ? 'Escreva ou fale em inglês para traduzir…' 
    : 'Escreva ou fale em português para traduzir…';
    
  // Atualiza o idioma do reconhecimento de voz (STT) se ativo
  if (recognizer) {
    recognizer.lang = isEnToPt ? 'en-US' : 'pt-BR';
  }
}

function renderTopics(){
  const grid = $('topics-grid');
  grid.innerHTML = '';
  TOPICS.forEach(topic => {
    const card = document.createElement('button');
    card.className = 'topic-card';
    const iconSVG = TOPIC_ICONS[topic.id] || '';
    card.innerHTML = `<div class="topic-icon-container">${iconSVG}</div><span class="topic-name">${topic.name}</span>`;
    card.addEventListener('click', () => startConversation(topic));
    grid.appendChild(card);
  });
}
$('btn-random-topic').addEventListener('click', () => {
  startConversation({ id: 'random', name: 'Conversa Aleatória', seed: RANDOM_SEED });
});

/* ---------- Navegação ---------- */
$('btn-chat-back').addEventListener('click', () => showScreen('home'));
$('btn-open-profile').addEventListener('click', () => { updateProfileStats(); showScreen('profile'); });
$('btn-profile-back').addEventListener('click', () => showScreen('home'));
$('btn-view-history').addEventListener('click', () => { loadHistory(); showScreen('history'); });
$('btn-history-back').addEventListener('click', () => showScreen('home'));
$('btn-clear-history').addEventListener('click', () => clearAllConversations());
$('btn-toggle-audio').addEventListener('click', () => {
  state.audioOn = !state.audioOn;
  $('btn-toggle-audio').innerHTML = state.audioOn 
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>`;
  if (!state.audioOn) {
    speechSynthesis.cancel();
    if (state.currentSpeakingButton) {
      resetSpeechButtonUI(state.currentSpeakingButton);
    }
    state.currentSpeakingText = null;
    state.currentSpeakingButton = null;
    state.currentSpeakingCharIndex = 0;
    state.currentUtterance = null;
  }
});

$('btn-edit-active-title').addEventListener('click', async () => {
  const currentTitle = state.topic ? state.topic.name : 'Tema';
  const newTitle = prompt('Digite o novo título para esta conversa:', currentTitle);
  if (newTitle === null) return;
  const cleanTitle = newTitle.trim();
  if (!cleanTitle) {
    alert('O título não pode ser vazio.');
    return;
  }
  
  state.topic.name = cleanTitle;
  $('chat-topic-title').textContent = cleanTitle;
  
  if (state.conversationId && state.user) {
    try {
      await db.collection('users').doc(state.user.uid).collection('conversations').doc(state.conversationId).update({
        topic: cleanTitle
      });
    } catch (err) {
      console.error('Erro ao atualizar título no Firestore:', err);
    }
  }
});

/* =====================================================================
   CONVERSA
   ===================================================================== */
async function startConversation(topic){
  state.topic = topic;
  state.messages = [];
  state.conversationId = null;
  state.readOnly = false;
  state.pendingAiTurn = null;
  state.pendingUserText = null;
  state.correctionsShown = 0;
  disableChatInputs(false);

  $('chat-topic-title').textContent = topic.name;
  
  const isTranslator = topic.id === 'translator';
  if (isTranslator) {
    state.translatorDirection = 'en-pt';
    $('chat-level-badge').classList.add('clickable');
    updateTranslatorDirectionUI();
  } else {
    $('chat-level-badge').classList.remove('clickable');
    $('chat-level-badge').textContent = LEVEL_LABEL[state.level];
    $('text-input').placeholder = 'Escreva ou fale em inglês…';
    if (recognizer) recognizer.lang = 'en-US';
  }
  $('chat-messages').innerHTML = '';
  $('text-input').value = '';

  $('input-bar-unified').classList.remove('hidden');

  showScreen('chat');
  setTyping(true);

  try {
    if (isTranslator) {
      setTyping(false);
      const welcomeEn = "Ready to translate! Write or speak in English (or tap 'English ➜ Portuguese' above to switch direction).";
      const welcomePt = "Pronto para traduzir! Escreva ou fale em inglês (ou toque em 'Inglês ➜ Português' acima para mudar a direção).";
      renderAiMessage(welcomeEn, welcomePt);
      pushModelMessage(welcomeEn, '', welcomePt);
      if (state.audioOn) speak(welcomeEn);
      await createConversationDoc(topic);
    } else {
      const aiTurn = await callAI([], topic, state.level);
      setTyping(false);
      renderAiMessage(aiTurn.reply_en, aiTurn.reply_pt || '');
      pushModelMessage(aiTurn.reply_en, '', aiTurn.reply_pt || '');
      if (state.audioOn) speak(aiTurn.reply_en);
      await createConversationDoc(topic);
    }
  } catch (err){
    setTyping(false);
    if (err.message === 'CONFIG_REQUIRED') {
      renderConfigError();
    } else {
      renderSystemError(err);
    }
    console.error(err);
  }
}

function setTyping(on){ $('typing-indicator').classList.toggle('hidden', !on); }

function renderUserMessage(text, audioUrl){
  const row = document.createElement('div');
  row.className = 'msg-row user';
  
  let audioBtnHTML = '';
  if (audioUrl) {
    audioBtnHTML = `<button class="btn-play-user-audio" title="Ouvir minha voz"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg></button>`;
  }
  
  let editBtnHTML = '';
  if (!state.readOnly) {
    editBtnHTML = `<button class="btn-edit-user-text" title="Corrigir o que eu quis falar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg></button>`;
  }
  
  row.innerHTML = `
    <div class="bubble user">
      <div class="user-message-view">
        <span class="user-text-content"></span>
        ${audioBtnHTML}
        ${editBtnHTML}
      </div>
      <div class="user-message-edit hidden">
        <input type="text" class="edit-user-input" />
        <button class="btn-save-edit" title="Salvar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="20 6 9 17 4 12"></polyline></svg></button>
        <button class="btn-cancel-edit" title="Cancelar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>
      </div>
    </div>
  `;
  
  const textSpan = row.querySelector('.user-text-content');
  textSpan.textContent = text;
  
  if (audioUrl) {
    const playBtn = row.querySelector('.btn-play-user-audio');
    playBtn.addEventListener('click', () => {
      const audio = new Audio(audioUrl);
      audio.play();
    });
  }
  
  if (!state.readOnly) {
    const editBtn = row.querySelector('.btn-edit-user-text');
    const viewDiv = row.querySelector('.user-message-view');
    const editDiv = row.querySelector('.user-message-edit');
    const input = row.querySelector('.edit-user-input');
    const saveBtn = row.querySelector('.btn-save-edit');
    const cancelBtn = row.querySelector('.btn-cancel-edit');
    
    editBtn.addEventListener('click', () => {
      if (!state.pendingAiTurn) return; // Só edita antes de avançar a conversa
      input.value = textSpan.textContent;
      viewDiv.classList.add('hidden');
      editDiv.classList.remove('hidden');
      input.focus();
    });
    
    cancelBtn.addEventListener('click', () => {
      editDiv.classList.add('hidden');
      viewDiv.classList.remove('hidden');
    });
    
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') saveBtn.click();
      if (e.key === 'Escape') cancelBtn.click();
    });
    
    saveBtn.addEventListener('click', () => {
      const newText = input.value.trim();
      if (!newText || newText === textSpan.textContent) {
        cancelBtn.click();
        return;
      }
      editDiv.classList.add('hidden');
      viewDiv.classList.remove('hidden');
      textSpan.textContent = newText;
      
      handleUserTextCorrection(newText);
    });
  }
  
  $('chat-messages').appendChild(row);
  scrollChatToBottom();
}

function renderFeedback(feedbackText){
  if (!feedbackText) return;
  const tpl = $('tpl-feedback').content.cloneNode(true);
  tpl.querySelector('.feedback-text').textContent = feedbackText;
  $('chat-messages').appendChild(tpl);
  scrollChatToBottom();
}

function renderAiMessage(text, translation){
  const row = document.createElement('div');
  row.className = 'msg-row ai';
  
  let translationBtnHTML = '';
  let translationAreaHTML = '';
  
  const isTranslator = state.topic && state.topic.id === 'translator';
  
  if (translation) {
    translationBtnHTML = `
      <button class="btn-translate-icon ${isTranslator ? 'active' : ''}" title="${isTranslator ? 'Ocultar tradução' : 'Ver tradução'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="2" y1="12" x2="22" y2="12"></line>
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
        </svg>
      </button>
    `;
    translationAreaHTML = `
      <div class="translation-area ${isTranslator ? '' : 'hidden'}">
        <p class="translation-text">${translation}</p>
      </div>
    `;
  }
  
  let audioBtnHTML = `<button class="btn-play-ai-audio" title="Ouvir novamente"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg></button>`;
  
  row.innerHTML = `
    <div class="bubble ai">
      <div class="ai-message-header">
        <span class="ai-text-content"></span>
        <div class="ai-message-actions">
          ${audioBtnHTML}
          ${translationBtnHTML}
        </div>
      </div>
      ${translationAreaHTML}
    </div>
  `;
  
  row.querySelector('.ai-text-content').textContent = text;
  
  const playBtn = row.querySelector('.btn-play-ai-audio');
  playBtn.addEventListener('click', () => {
    if (state.audioOn && speechSynthesis.speaking && state.currentSpeakingText && state.currentSpeakingButton === playBtn) {
      ciclarVelocidade();
      speak(state.currentSpeakingText, playBtn, state.currentSpeakingCharIndex);
    } else {
      speak(text, playBtn);
    }
  });
  
  if (translation) {
    const btn = row.querySelector('.btn-translate-icon');
    const area = row.querySelector('.translation-area');
    btn.addEventListener('click', () => {
      const isHidden = area.classList.toggle('hidden');
      btn.title = isHidden ? 'Ver tradução' : 'Ocultar tradução';
      btn.classList.toggle('active', !isHidden);
    });
  }
  
  $('chat-messages').appendChild(row);
  scrollChatToBottom();
}

function renderSystemError(err){
  const row = document.createElement('div');
  row.className = 'msg-row ai';
  
  let message = '⚠️ Não consegui falar com a IA agora. Verifique sua internet ou tente novamente em instantes.';
  
  if (err && err.message) {
    if (err.message.includes('429')) {
      message = '⚠️ <strong>Limite de requisições excedido (Erro 429):</strong> Sua chave de API atingiu o limite de chamadas permitidas por minuto (Rate Limit) da cota gratuita da IA. Por favor, aguarde cerca de 1 minuto antes de enviar uma nova mensagem ou troque de provedor/modelo no seu Perfil.';
    } else if (err.message.includes('401') || err.message.includes('403') || err.message.includes('400')) {
      message = '⚠️ <strong>Erro de autenticação ou chave inválida:</strong> A conexão foi recusada pelo provedor de IA. Verifique se copiou sua chave de API corretamente nas configurações de Perfil e se ela está ativa.';
    }
  }
  
  row.innerHTML = `<div class="bubble ai" style="border: 1px solid var(--danger); background: #fdf2f2; color: var(--danger);">${message}</div>`;
  $('chat-messages').appendChild(row);
  scrollChatToBottom();
}

function scrollChatToBottom(){
  const box = $('chat-messages');
  box.scrollTop = box.scrollHeight;
}

function pushUserMessage(text, audioUrl){ state.messages.push({ role: 'user', content: text, audioUrl }); }
function pushModelMessage(text, feedback_pt, reply_pt){ state.messages.push({ role: 'model', content: text, feedback_pt, reply_pt }); }

/* ---- Envio (modo texto) ---- */
$('text-input').addEventListener('input', function(){
  this.style.height = 'auto';
  this.style.height = Math.min(this.scrollHeight, 120) + 'px';
});
$('text-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); $('btn-send-text').click(); }
});
$('btn-send-text').addEventListener('click', () => {
  const input = $('text-input');
  const text = input.value.trim();
  if (!text) return;
  input.value = ''; input.style.height = 'auto';
  handleUserTurn(text);
});

async function handleUserTurn(text){
  if (state.readOnly) return;
  
  const audioUrl = currentAudioUrl;
  currentAudioUrl = null;
  
  renderUserMessage(text, audioUrl);
  pushUserMessage(text, audioUrl);
  setTyping(true);
  disableChatInputs(true);

  try {
    const aiTurn = await callAI(state.messages, state.topic, state.level);
    setTyping(false);
    
    if (state.topic && state.topic.id === 'translator') {
      renderFeedback(aiTurn.feedback_pt);
      renderAiMessage(aiTurn.reply_en, aiTurn.reply_pt || '');
      pushModelMessage(aiTurn.reply_en, aiTurn.feedback_pt, aiTurn.reply_pt || '');
      if (state.audioOn) speak(aiTurn.reply_en);
      await appendMessagesToConversation(text, aiTurn);
      disableChatInputs(false);
    } else {
      // 1. Exibe feedback de correção
      renderFeedback(aiTurn.feedback_pt);
      
      // 2. Guarda o restante do turno da IA no estado para liberação posterior
      state.pendingAiTurn = aiTurn;
      state.pendingUserText = text;
      
      // 3. Exibe o botão de confirmação de leitura
      renderCorrectionConfirmation();
    }
  } catch (err){
    setTyping(false);
    disableChatInputs(false);
    if (err.message === 'CONFIG_REQUIRED') {
      renderConfigError();
    } else {
      renderSystemError(err);
    }
    console.error(err);
  }
}

/* =====================================================================
   VOZ — reconhecimento (STT) e síntese (TTS) via Web Speech API
   ===================================================================== */
let audioStream = null;
let mediaRecorder = null;
let audioChunks = [];
let currentAudioUrl = null;

const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;
if (SpeechRecognitionAPI){
  recognizer = new SpeechRecognitionAPI();
  recognizer.lang = 'en-US';
  recognizer.interimResults = true;
  recognizer.continuous = true;

  recognizer.onresult = (event) => {
    let transcript = '';
    for (let i = 0; i < event.results.length; i++) transcript += event.results[i][0].transcript;
    const input = $('text-input');
    input.value = transcript;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  };
  recognizer.onend = () => {
    state.recognizing = false;
    $('btn-mic').classList.remove('recording');
    $('btn-mic').innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;
    
    const isTranslator = state.topic && state.topic.id === 'translator';
    $('text-input').placeholder = isTranslator ? 'Escreva ou fale em inglês para traduzir…' : 'Escreva ou fale em inglês…';

    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try { mediaRecorder.stop(); } catch(e) {}
    }
    if (audioStream) {
      audioStream.getTracks().forEach(track => track.stop());
    }
    
    const finalText = $('text-input').value.trim();
    if (finalText){
      $('text-input').value = '';
      $('text-input').style.height = 'auto';
      handleUserTurn(finalText);
    }
  };
  recognizer.onerror = (e) => {
    state.recognizing = false;
    $('btn-mic').classList.remove('recording');
    $('btn-mic').innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;
    
    const isTranslator = state.topic && state.topic.id === 'translator';
    $('text-input').placeholder = isTranslator ? 'Escreva ou fale em inglês para traduzir…' : 'Escreva ou fale em inglês…';

    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try { mediaRecorder.stop(); } catch(e) {}
    }
    if (audioStream) {
      audioStream.getTracks().forEach(track => track.stop());
    }
    
    if (e.error !== 'no-speech') console.error('Speech recognition error', e.error);
  };
}

function startVoiceRecording(){
  if (!recognizer){
    alert('Seu navegador não suporta reconhecimento de voz. Tente pelo Google Chrome ou use o modo texto.');
    return;
  }
  if (state.recognizing) return;
  
  speechSynthesis.cancel();
  
  const input = $('text-input');
  const isTranslator = state.topic && state.topic.id === 'translator';
  const isEnToPt = state.translatorDirection === 'en-pt';
  
  if (isTranslator) {
    input.placeholder = isEnToPt 
      ? 'Ouvindo sua voz... fale em inglês' 
      : 'Ouvindo sua voz... fale em português';
    recognizer.lang = isEnToPt ? 'en-US' : 'pt-BR';
  } else {
    input.placeholder = 'Ouvindo sua voz... fale em inglês';
    recognizer.lang = 'en-US';
  }
  input.value = '';
  
  state.recognizing = true;
  $('btn-mic').classList.add('recording');
  $('btn-mic').innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2" ry="2"/></svg>`;
  
  navigator.mediaDevices.getUserMedia({ audio: true })
    .then(stream => {
      audioStream = stream;
      mediaRecorder = new MediaRecorder(stream);
      audioChunks = [];
      
      mediaRecorder.ondataavailable = event => {
        audioChunks.push(event.data);
      };
      
      mediaRecorder.onstop = () => {
        const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
        currentAudioUrl = URL.createObjectURL(audioBlob);
      };
      
      mediaRecorder.start();
      try { recognizer.start(); } catch (e) {}
    })
    .catch(err => {
      console.warn('Não foi possível gravar áudio local:', err);
      try { recognizer.start(); } catch (e) {}
    });
}

function stopVoiceRecording(){
  if (state.recognizing){
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try { mediaRecorder.stop(); } catch(e) {}
    }
    if (audioStream) {
      audioStream.getTracks().forEach(track => track.stop());
    }
    recognizer.stop();
  }
}

$('btn-mic').addEventListener('click', () => {
  if (state.recognizing){
    stopVoiceRecording();
  } else {
    startVoiceRecording();
  }
});

const AUDIO_ICON_HTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`;

function updateSpeechButtonUI(btn) {
  if (!btn) return;
  let speedText = 'Normal';
  if (state.audioSpeed === 'slow') speedText = 'Devagar';
  else if (state.audioSpeed === 'fast') speedText = 'Rápido';
  
  btn.innerHTML = `<span class="speed-badge-text">${speedText}</span>`;
  btn.title = `Velocidade: ${speedText} (Clique para alterar)`;
  btn.classList.add('playing');
}

function resetSpeechButtonUI(btn) {
  if (!btn) return;
  btn.innerHTML = AUDIO_ICON_HTML;
  btn.title = 'Ouvir novamente';
  btn.classList.remove('playing');
}

function ciclarVelocidade() {
  if (state.audioSpeed === 'normal') {
    state.audioSpeed = 'slow';
  } else if (state.audioSpeed === 'slow') {
    state.audioSpeed = 'fast';
  } else {
    state.audioSpeed = 'normal';
  }
}

function getAmericanVoice() {
  if (!('speechSynthesis' in window)) return null;
  const voices = speechSynthesis.getVoices();
  const americanVoices = voices.filter(v => v.lang.toLowerCase().replace('_', '-') === 'en-us');
  if (americanVoices.length === 0) return null;
  
  const preferredVoiceNames = [
    'natural',       // Vozes neurais do Edge
    'google us',     // Google US English
    'microsoft aria',// Aria
    'david',         // David
    'zira',          // Zira
    'mark',          // Mark
    'samantha',      // macOS
    'alex'           // macOS
  ];
  
  for (const pref of preferredVoiceNames) {
    const found = americanVoices.find(v => v.name.toLowerCase().includes(pref));
    if (found) return found;
  }
  return americanVoices[0];
}

function speak(text, btn = null, resumeFromIndex = 0){
  if (!('speechSynthesis' in window)) return;
  
  if (!btn) {
    const playButtons = document.querySelectorAll('.btn-play-ai-audio');
    if (playButtons.length > 0) {
      btn = playButtons[playButtons.length - 1];
    }
  }
  
  if (state.currentSpeakingButton && state.currentSpeakingButton !== btn) {
    resetSpeechButtonUI(state.currentSpeakingButton);
  }
  
  state.currentSpeakingText = text;
  state.currentSpeakingCharIndex = resumeFromIndex;
  state.currentSpeakingButton = btn;
  
  speechSynthesis.cancel();
  
  updateSpeechButtonUI(btn);
  
  const textToSpeak = resumeFromIndex > 0 ? text.substring(resumeFromIndex) : text;
  if (!textToSpeak.trim()) {
    resetSpeechButtonUI(btn);
    state.currentSpeakingButton = null;
    state.currentUtterance = null;
    return;
  }
  
  const utter = new SpeechSynthesisUtterance(textToSpeak);
  utter.lang = 'en-US';
  
  const voice = getAmericanVoice();
  if (voice) {
    utter.voice = voice;
  }
  
  state.currentUtterance = utter;
  
  let rate = 0.98;
  if (state.audioSpeed === 'slow') rate = 0.65;
  else if (state.audioSpeed === 'fast') rate = 1.3;
  
  utter.rate = rate;
  
  utter.onboundary = (event) => {
    if (event.name === 'word') {
      state.currentSpeakingCharIndex = resumeFromIndex + event.charIndex;
    }
  };
  
  utter.onend = () => {
    if (state.currentUtterance === utter) {
      resetSpeechButtonUI(btn);
      state.currentSpeakingText = null;
      state.currentSpeakingButton = null;
      state.currentSpeakingCharIndex = 0;
      state.currentUtterance = null;
    }
  };
  
  utter.onerror = () => {
    if (state.currentUtterance === utter) {
      resetSpeechButtonUI(btn);
      state.currentSpeakingText = null;
      state.currentSpeakingButton = null;
      state.currentSpeakingCharIndex = 0;
      state.currentUtterance = null;
    }
  };
  
  speechSynthesis.speak(utter);
}

/* =====================================================================
   IA — chamada com fallback entre provedores
   ===================================================================== */
function buildSystemPrompt(topic, level, isPronunciationCorrection, isDisagreement = false){
  if (topic && topic.id === 'translator') {
    let pronunciationRule = '';
    if (isPronunciationCorrection) {
      pronunciationRule = `
- DICA DE PRONÚNCIA OBRIGATÓRIA: O usuário tentou falar esta frase por voz e o reconhecimento de voz transcreveu de forma incorreta ou ele teve dificuldade de pronúncia. Na propriedade "feedback_pt", você DEVE incluir dicas de pronúncia muito práticas em português para a frase ou palavras difíceis (ex: contrastes fonéticos como 'beach' vs 'bitch', posição dos lábios/língua, sílabas tônicas, etc.).`;
    }

    if (state.translatorDirection === 'pt-en') {
      return `You are a strict, automatic Portuguese-to-English translation engine.
CRITICAL RULE: Under NO circumstances should you reply, answer, or converse with the user's input. You must ONLY translate the user's input.
If the user asks a question, do NOT answer it. Simply translate the question itself.
For example, if the user input is "Como você está?", do NOT reply "I am fine" in English or Portuguese. Instead, your output must translate that question directly:
- "reply_en": "How are you?" (the direct translation to English)
- "reply_pt": "Como você está?" (the original sentence in Portuguese)
- "feedback_pt": "" (or tips about the translated English phrase)

Your tasks:
1. Translate the exact user's Portuguese sentence directly into natural, fluent English. Put this translation in the "reply_en" field.
2. Put the user's original Portuguese sentence in the "reply_pt" field.
3. If there are interesting grammar tips, alternative translations, or natural phrasing options in English, write a short, helpful explanation in Brazilian Portuguese in the "feedback_pt" field. Otherwise, put "".
${pronunciationRule}

You must always reply with ONLY a single valid JSON object and nothing else (no markdown, no code fences, no extra commentary), in this exact shape:
{"feedback_pt": "string", "reply_en": "string", "reply_pt": "string"}`;
    } else {
      return `You are a strict, automatic English-to-Portuguese translation engine.
CRITICAL RULE: Under NO circumstances should you reply, answer, or converse with the user's input. You must ONLY translate the user's input.
If the user asks a question, do NOT answer it. Simply translate the question itself.
For example, if the user input is "How are you?", do NOT reply "I am fine" in English or Portuguese. Instead, your output must translate that question directly:
- "reply_pt": "Como você está?"
- "reply_en": "How are you?" (or the corrected version of the question)
- "feedback_pt": "" (or grammar correction tips if there was a grammar error)

Your tasks:
1. Translate the exact user's English sentence directly into natural, fluent Brazilian Portuguese. Put this direct translation in the "reply_pt" field.
2. Analyze the user's English sentence for grammatical, spelling, or vocabulary errors.
3. If there are mistakes in the user's English sentence, provide a short, constructive explanation in Brazilian Portuguese in the "feedback_pt" field. Otherwise, put an empty string "".
4. Put the corrected version of the user's English sentence in the "reply_en" field. If the user's sentence was correct, put their original sentence in "reply_en".
${pronunciationRule}

You must always reply with ONLY a single valid JSON object and nothing else (no markdown, no code fences, no extra commentary), in this exact shape:
{"feedback_pt": "string", "reply_en": "string", "reply_pt": "string"}`;
    }
  }

  let pronunciationRule = '';
  if (isPronunciationCorrection) {
    pronunciationRule = `
- DICA DE PRONÚNCIA OBRIGATÓRIA: O usuário tentou falar esta frase por voz e o reconhecimento de voz transcreveu de forma incorreta ou ele teve dificuldade de pronúncia. Na propriedade "feedback_pt", você DEVE incluir dicas de pronúncia muito práticas em português para a frase ou palavras difíceis que ele corrigiu (ex: contrastes fonéticos como 'beach' vs 'bitch', posição dos lábios/língua, sílabas tônicas, etc.).`;
  }

  if (isDisagreement) {
    return `You are role-playing as a casual, friendly native American English teacher talking to a Brazilian student.
The student is disagreeing with or asking about your last grammar/vocabulary correction.
They will provide a structured message containing:
- "Minha frase original": the phrase they said.
- "Sua correção": the grammar feedback/correction you previously gave.
- "Minha contestação": their doubt, question, or disagreement.

Your task:
1. Analyze their feedback or doubt carefully against the original sentence and your correction.
2. If their original phrasing was actually correct or natural in a casual, regional, or spoken context, validate it warmly, apologize for the rigid correction, and explain the difference.
3. If your correction is indeed standard/better, explain why gently, friendly, and constructively in Brazilian Portuguese.
4. Reply back IN ENGLISH, casual and friendly, continuing the role-play scenario. Keep your English reply short (1-2 sentences).
5. Output ONLY a valid JSON object in this exact shape:
{"feedback_pt": "your explanation about the correction/disagreement in Portuguese (maximum 3 sentences)", "reply_en": "your in-character response IN ENGLISH, ending with a simple question", "reply_pt": "direct Portuguese translation of reply_en"}

Tone: Friendly, casual, encouraging, and clear.`;
  }

  return `You are role-playing as a casual, friendly native American conversation partner to help a Brazilian student practice spoken English.
Tone & Style: Always sound like a friendly, casual American native in everyday life. Avoid formal textbook-like language, stiff greetings, or sounding like a rigid AI. Use natural phrasing, everyday idioms, and common contractions (e.g., "gonna", "wanna", "how's it going", "what's up", "hey") while matching the complexity to the student's level. Be warm, supportive, and conversational.
Scenario: ${topic.seed}
Student level: ${LEVEL_LABEL[level]}.

You must always reply with ONLY a single valid JSON object and nothing else (no markdown, no code fences, no extra commentary), in this exact shape:
{"feedback_pt": "string", "reply_en": "string", "reply_pt": "string"}

Rules:
- "feedback_pt": short, kind feedback IN BRAZILIAN PORTUGUESE about the grammar, vocabulary, or word choice of the student's LAST message. Act as a friendly American native giving helpful tips, not a formal school teacher. If they made mistakes, point out at most 1-2 errors, explain briefly in Portuguese, and OBLIGATORILY show the fully corrected sentence in English (ensure that the corrected sentence itself is written in English, while the explanation is in Portuguese). If there are no mistakes, give a brief encouraging comment in Portuguese instead. Maximum 3 sentences. If there is no student message yet (conversation just starting), return an empty string "".${pronunciationRule}
- "reply_en": your natural, casual, and in-character reply IN ENGLISH, using natural native American phrasing. CONVERSATIONAL VARIATION RULE: Vary the length of your responses naturally between short, medium, and occasionally slightly longer sentences depending on the context of the conversation. However, ensure that the overall message remains comfortable to listen to and speak back to (avoid huge walls of text). Match vocabulary and sentence complexity strictly to the student's level: ${LEVEL_LABEL[level]}. Always end with a single, simple question to keep the student talking. Never break character, never mix Portuguese, and never mention that you are an AI.
- "reply_pt": a direct, natural translation in Portuguese of your "reply_en" message.`;
}

async function callAI(history, topic, level, isPronunciationCorrection = false, isDisagreement = false){
  if (!state.aiConfig || !state.aiConfig.provider || !state.aiConfig.apiKey) {
    throw new Error('CONFIG_REQUIRED');
  }

  const systemPrompt = buildSystemPrompt(topic, level, isPronunciationCorrection, isDisagreement);
  
  const isTranslator = topic && topic.id === 'translator';
  let lastUserContent = '';
  if (isTranslator) {
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].role === 'user') {
        lastUserContent = history[i].content;
        break;
      }
    }
  }

  const contextMessages = isTranslator
    ? [{ role: 'user', content: lastUserContent }]
    : (history.length
        ? history.map(m => ({ role: m.role, content: m.content }))
        : [{ role: 'user', content: '(Start the conversation now, naturally, in character.)' }]);

  const { provider, model, apiKey } = state.aiConfig;
  let res;

  if (provider === 'gemini') {
    res = await callGemini(systemPrompt, contextMessages, apiKey, model);
  } else if (provider === 'groq') {
    res = await callGroq(systemPrompt, contextMessages, apiKey, model);
  } else if (provider === 'openai') {
    res = await callOpenAI(systemPrompt, contextMessages, apiKey, model);
  } else {
    throw new Error('Provedor de IA desconhecido.');
  }

  if (res) {
    if (res.reply_en) res.reply_en = res.reply_en.trim();
    if (res.reply_pt) res.reply_pt = res.reply_pt.trim();
    if (res.feedback_pt) res.feedback_pt = res.feedback_pt.trim();
  }
  return res;
}

async function callGemini(systemPrompt, messages, apiKey, model){
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: messages.map(m => ({ role: m.role === 'model' ? 'model' : 'user', parts: [{ text: m.content }] })),
    generationConfig: { temperature: 0.8, responseMimeType: 'application/json' },
  };
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  const parsed = safeParseJSON(text);
  if (!parsed) throw new Error('Gemini: resposta em formato inesperado');
  return parsed;
}

async function callGroq(systemPrompt, messages, apiKey, model){
  const url = 'https://api.groq.com/openai/v1/chat/completions';
  const body = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      ...messages.map(m => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.content })),
    ],
    temperature: 0.8,
    response_format: { type: 'json_object' },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  const parsed = safeParseJSON(text);
  if (!parsed) throw new Error('Groq: resposta em formato inesperado');
  return parsed;
}

function safeParseJSON(text){
  if (!text) return null;
  try { return JSON.parse(text); }
  catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (match){ try { return JSON.parse(match[0]); } catch { return null; } }
    return null;
  }
}

/* =====================================================================
   FIRESTORE — persistência de conversas e estatísticas
   ===================================================================== */
async function createConversationDoc(topic){
  const firstMessage = state.messages[0];
  const ref = await db.collection('users').doc(state.user.uid).collection('conversations').add({
    topic: topic.name, topicId: topic.id, mode: state.mode, level: state.level,
    startedAt: firebase.firestore.FieldValue.serverTimestamp(),
    messages: [{ 
      role: 'model', 
      content: firstMessage.content, 
      feedback_pt: '', 
      reply_pt: firstMessage.reply_pt || '', 
      ts: Date.now() 
    }],
  });
  state.conversationId = ref.id;
  await db.collection('users').doc(state.user.uid).update({
    'stats.totalConversations': firebase.firestore.FieldValue.increment(1),
  });
}

async function appendMessagesToConversation(userText, aiTurn){
  if (!state.conversationId) return;
  const ref = db.collection('users').doc(state.user.uid).collection('conversations').doc(state.conversationId);
  await ref.update({
    messages: firebase.firestore.FieldValue.arrayUnion(
      { role: 'user', content: userText, ts: Date.now() },
      { role: 'model', content: aiTurn.reply_en, feedback_pt: aiTurn.feedback_pt || '', reply_pt: aiTurn.reply_pt || '', ts: Date.now() }
    ),
  });
  await db.collection('users').doc(state.user.uid).update({
    'stats.totalMessages': firebase.firestore.FieldValue.increment(1),
  });
}

async function loadHistory(){
  const list = $('history-list');
  list.innerHTML = '<p class="history-empty">Carregando…</p>';
  const snap = await db.collection('users').doc(state.user.uid).collection('conversations')
    .orderBy('startedAt', 'desc').limit(30).get();

  if (snap.empty){
    list.innerHTML = '<p class="history-empty">Você ainda não teve nenhuma conversa. Que tal começar uma agora?</p>';
    $('btn-clear-history').classList.add('hidden');
    return;
  }
  $('btn-clear-history').classList.remove('hidden');
  list.innerHTML = '';
  snap.forEach(doc => {
    const data = doc.data();
    const date = data.startedAt ? data.startedAt.toDate().toLocaleDateString('pt-BR') : '';
    const item = document.createElement('div');
    item.className = 'history-item';
    const modeText = data.mode === 'voice' ? 'Voz' : 'Texto';
    item.innerHTML = `
      <div class="history-item-info">
        <div class="history-item-topic-row">
          <span class="history-item-topic">${data.topic}</span>
          <button class="btn-edit-conv-title" title="Editar título da conversa">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
            </svg>
          </button>
        </div>
        <span class="history-item-meta">${date} · ${LEVEL_LABEL[data.level] || ''} · ${modeText}</span>
      </div>
      <div class="history-item-right">
        <button class="btn-delete-conv" title="Apagar conversa">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            <line x1="10" y1="11" x2="10" y2="17"></line>
            <line x1="14" y1="11" x2="14" y2="17"></line>
          </svg>
        </button>
        <svg class="history-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="9 18 15 12 9 6"></polyline></svg>
      </div>`;
    item.addEventListener('click', () => openConversationReadOnly(data));
    
    const editTitleBtn = item.querySelector('.btn-edit-conv-title');
    editTitleBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const newTitle = prompt('Digite o novo título para esta conversa:', data.topic);
      if (newTitle === null) return;
      const cleanTitle = newTitle.trim();
      if (!cleanTitle) {
        alert('O título não pode ser vazio.');
        return;
      }
      
      try {
        await db.collection('users').doc(state.user.uid).collection('conversations').doc(doc.id).update({
          topic: cleanTitle
        });
        await loadHistory();
      } catch (err) {
        console.error('Erro ao atualizar título no histórico:', err);
        alert('Não foi possível atualizar o título. Verifique sua conexão.');
      }
    });
    
    const deleteBtn = item.querySelector('.btn-delete-conv');
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteConversation(doc.id, data);
    });
    
    list.appendChild(item);
  });
}

async function deleteConversation(docId, data) {
  const confirmDelete = confirm(`Tem certeza que deseja apagar a conversa sobre "${data.topic}"?\nEsta ação não poderá ser desfeita.`);
  if (!confirmDelete) return;

  try {
    // 1. Deletar do Firestore
    await db.collection('users').doc(state.user.uid).collection('conversations').doc(docId).delete();

    // 2. Decrementar estatísticas de conversas
    await db.collection('users').doc(state.user.uid).update({
      'stats.totalConversations': firebase.firestore.FieldValue.increment(-1)
    });

    // 3. Decrementar total de mensagens do usuário contidas nesta conversa
    const userMsgsCount = (data.messages || []).filter(m => m.role === 'user').length;
    if (userMsgsCount > 0) {
      await db.collection('users').doc(state.user.uid).update({
        'stats.totalMessages': firebase.firestore.FieldValue.increment(-userMsgsCount)
      });
    }

    // 4. Recarregar histórico
    await loadHistory();
  } catch (err) {
    console.error("Erro ao apagar conversa:", err);
    alert("Não foi possível apagar a conversa. Verifique sua conexão e tente novamente.");
  }
}

async function clearAllConversations() {
  const confirmDelete = confirm("Tem certeza de que deseja APAGAR TODAS as suas conversas anteriores?\nEsta ação apagará todo o histórico permanentemente e não poderá ser desfeita.");
  if (!confirmDelete) return;

  const doubleConfirm = confirm("Confirmação final: Deseja realmente excluir todas as conversas do seu histórico?");
  if (!doubleConfirm) return;

  try {
    $('btn-clear-history').disabled = true;
    const list = $('history-list');
    list.innerHTML = '<p class="history-empty">Apagando tudo…</p>';

    // 1. Buscar todas as conversas
    const snap = await db.collection('users').doc(state.user.uid).collection('conversations').get();
    
    if (snap.empty) {
      await loadHistory();
      $('btn-clear-history').disabled = false;
      return;
    }

    const batch = db.batch();
    snap.forEach(doc => {
      batch.delete(doc.ref);
    });

    // Executar deleção em lote
    await batch.commit();

    // 2. Zerar estatísticas no Firestore
    await db.collection('users').doc(state.user.uid).update({
      'stats.totalConversations': 0,
      'stats.totalMessages': 0
    });

    $('btn-clear-history').disabled = false;
    await loadHistory();
  } catch (err) {
    console.error("Erro ao apagar todo o histórico:", err);
    alert("Não foi possível apagar todas as conversas. Verifique sua conexão e tente novamente.");
    $('btn-clear-history').disabled = false;
    await loadHistory();
  }
}

function openConversationReadOnly(data){
  state.readOnly = true;
  $('chat-topic-title').textContent = data.topic;
  $('chat-level-badge').textContent = LEVEL_LABEL[data.level] || '';
  $('chat-messages').innerHTML = '';
  $('input-bar-unified').classList.add('hidden');

  (data.messages || []).forEach(m => {
    if (m.role === 'user') renderUserMessage(m.content);
    else {
      if (m.feedback_pt) renderFeedback(m.feedback_pt);
      renderAiMessage(m.content, m.reply_pt || '');
    }
  });
  showScreen('chat');
}

async function updateProfileStats(){
  const snap = await db.collection('users').doc(state.user.uid).get();
  const stats = snap.data()?.stats || { totalConversations: 0, totalMessages: 0 };
  $('stat-conversations').textContent = stats.totalConversations || 0;
  $('stat-messages').textContent = stats.totalMessages || 0;
  updateAiUsageSection();
}

async function updateAiUsageSection() {
  const usageCard = $('ai-usage-card');
  const countEl = $('usage-count');
  const limitsEl = $('usage-limits-box');
  
  if (!state.aiConfig || !state.aiConfig.provider) {
    usageCard.classList.add('hidden');
    return;
  }
  
  usageCard.classList.remove('hidden');
  countEl.textContent = 'Carregando…';
  
  const todayCount = await getTodayMessageCount();
  countEl.textContent = todayCount;
  
  const provider = state.aiConfig.provider;
  let limitsHTML = '';
  
  if (provider === 'gemini') {
    limitsHTML = `
      <p>💡 <strong>Google Gemini (Plano Gratuito):</strong></p>
      <p>• Limite de requisições por minuto (RPM): <strong>15 RPM</strong></p>
      <p>• Limite de requisições por dia (RPD): <strong>1.500 RPD</strong></p>
      <p>• Seu consumo diário estimado: <strong>${todayCount} / 1.500 mensagens</strong>.</p>
    `;
  } else if (provider === 'groq') {
    limitsHTML = `
      <p>💡 <strong>Groq Cloud (Plano Gratuito):</strong></p>
      <p>• Limite de requisições por minuto: <strong>~30 a 144 RPM</strong> (conforme o modelo).</p>
      <p>• Limite de tokens por dia: <strong>Limites diários variáveis</strong> por modelo.</p>
      <p>• Suas mensagens enviadas hoje: <strong>${todayCount}</strong>.</p>
    `;
  } else if (provider === 'openai') {
    limitsHTML = `
      <p>💡 <strong>OpenAI Developer Platform:</strong></p>
      <p>• O consumo e limites dependem da cota do seu nível de faturamento (Tier 1 a 5) e do saldo em dólares recarregado em sua conta.</p>
      <p>• Suas mensagens enviadas hoje: <strong>${todayCount}</strong>.</p>
    `;
  }
  
  limitsEl.innerHTML = limitsHTML;
}

async function getTodayMessageCount() {
  if (!state.user) return 0;
  
  const startOfDayTs = new Date();
  startOfDayTs.setHours(0, 0, 0, 0);
  const startOfDayMs = startOfDayTs.getTime();
  
  let count = 0;
  try {
    const snap = await db.collection('users')
      .doc(state.user.uid)
      .collection('conversations')
      .orderBy('startedAt', 'desc')
      .limit(15)
      .get();
      
    snap.forEach(doc => {
      const data = doc.data();
      if (data && data.messages) {
        const todayUserMsgs = data.messages.filter(m => 
          m.role === 'user' && m.ts && m.ts >= startOfDayMs
        );
        count += todayUserMsgs.length;
      }
    });
  } catch (e) {
    console.error("Erro ao calcular contagem de mensagens de hoje:", e);
  }
  return count;
}

/* Ao sair da tela de histórico/perfil e voltar para o chat, restaura os
   inputs corretos caso o usuário inicie uma nova conversa em seguida. */
$('btn-chat-back').addEventListener('click', () => { state.readOnly = false; });

/* =====================================================================
   CONFIGURAÇÕES DE IA — FUNÇÕES AUXILIARES, EVENTOS E PERSISTÊNCIA
   ===================================================================== */

const RECOMMENDED_MODELS = {
  gemini: [
    { value: 'gemini-2.0-flash', name: 'gemini-2.0-flash (Recomendado)' },
    { value: 'gemini-1.5-flash', name: 'gemini-1.5-flash (Mais leve)' },
    { value: 'gemini-1.5-pro', name: 'gemini-1.5-pro (Mais inteligente)' }
  ],
  groq: [
    { value: 'llama-3.3-70b-versatile', name: 'llama-3.3-70b-versatile (Recomendado)' },
    { value: 'llama3-8b-8192', name: 'llama-3-8b-8192 (Muito rápido)' },
    { value: 'mixtral-8x7b-32768', name: 'mixtral-8x7b (Balanceado)' }
  ],
  openai: [
    { value: 'gpt-4o-mini', name: 'gpt-4o-mini (Recomendado)' },
    { value: 'gpt-4o', name: 'gpt-4o (Alta performance)' }
  ]
};

const HELP_LINKS = {
  gemini: { text: 'Obtenha sua chave gratuita no Google AI Studio', url: 'https://aistudio.google.com/app/apikey' },
  groq: { text: 'Obtenha sua chave gratuita no Groq Cloud Console', url: 'https://console.groq.com/keys' },
  openai: { text: 'Obtenha sua chave na OpenAI API Platform', url: 'https://platform.openai.com/api-keys' }
};

async function loadAiConfig(user){
  const ref = db.collection('users').doc(user.uid);
  const snap = await ref.get();
  const data = snap.data();
  
  if (data && data.aiConfig) {
    state.aiConfig = data.aiConfig;
    
    $('settings-ai-provider').value = data.aiConfig.provider || '';
    updateModelsDropdown(data.aiConfig.provider || '');
    $('settings-ai-model').value = data.aiConfig.model || '';
    $('settings-ai-key').value = data.aiConfig.apiKey || '';
    
    if (data.aiConfig.provider) {
      $('settings-ai-model-group').classList.remove('hidden');
      $('settings-ai-key-group').classList.remove('hidden');
      updateHelpLink(data.aiConfig.provider);
    }
    validateAiSettingsForm();
    $('setup-warning-banner').classList.add('hidden');
  } else {
    state.aiConfig = null;
    
    $('settings-ai-provider').value = '';
    $('settings-ai-model').innerHTML = '';
    $('settings-ai-model-group').classList.add('hidden');
    $('settings-ai-key').value = '';
    $('settings-ai-key-group').classList.add('hidden');
    $('btn-save-ai-settings').disabled = true;
    
    $('setup-warning-banner').classList.remove('hidden');
  }
  updateAiUsageSection();
}

function updateModelsDropdown(provider) {
  const modelSelect = $('settings-ai-model');
  modelSelect.innerHTML = '';
  if (!provider || !RECOMMENDED_MODELS[provider]) {
    $('settings-ai-model-group').classList.add('hidden');
    return;
  }
  RECOMMENDED_MODELS[provider].forEach(m => {
    const opt = document.createElement('option');
    opt.value = m.value;
    opt.textContent = m.name;
    modelSelect.appendChild(opt);
  });
  $('settings-ai-model-group').classList.remove('hidden');
}

function updateHelpLink(provider) {
  const helpLink = $('settings-ai-help-link');
  helpLink.innerHTML = '';
  if (provider && HELP_LINKS[provider]) {
    const { text, url } = HELP_LINKS[provider];
    helpLink.innerHTML = `<a href="${url}" target="_blank" rel="noopener noreferrer">${text} →</a>`;
  }
}

function validateAiSettingsForm() {
  const provider = $('settings-ai-provider').value;
  const model = $('settings-ai-model').value;
  const key = $('settings-ai-key').value.trim();
  
  const isValid = provider && model && key;
  $('btn-save-ai-settings').disabled = !isValid;
}

function renderConfigError(){
  const row = document.createElement('div');
  row.className = 'msg-row ai';
  row.innerHTML = `<div class="bubble ai" style="border: 1px solid var(--accent); background: var(--accent-tint); color: var(--accent-dark);">⚠️ <strong>Configuração necessária:</strong> Por favor, adicione sua chave de API nas configurações do Perfil para poder iniciar as conversas no SpeakUp.</div>`;
  $('chat-messages').appendChild(row);
  scrollChatToBottom();
}

async function callOpenAI(systemPrompt, messages, apiKey, model){
  const url = 'https://api.openai.com/v1/chat/completions';
  const body = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      ...messages.map(m => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.content })),
    ],
    temperature: 0.8,
    response_format: { type: 'json_object' },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  const parsed = safeParseJSON(text);
  if (!parsed) throw new Error('OpenAI: resposta em formato inesperado');
  return parsed;
}

// Event Listeners das Configurações de IA
$('settings-ai-provider').addEventListener('change', (e) => {
  const provider = e.target.value;
  updateModelsDropdown(provider);
  updateHelpLink(provider);
  
  if (provider) {
    $('settings-ai-key-group').classList.remove('hidden');
  } else {
    $('settings-ai-key-group').classList.add('hidden');
    $('settings-ai-model-group').classList.add('hidden');
  }
  validateAiSettingsForm();
});

$('settings-ai-model').addEventListener('change', validateAiSettingsForm);
$('settings-ai-key').addEventListener('input', validateAiSettingsForm);

$('btn-toggle-key-visibility').addEventListener('click', () => {
  const input = $('settings-ai-key');
  const btn = $('btn-toggle-key-visibility');
  if (input.type === 'password') {
    input.type = 'text';
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;
  } else {
    input.type = 'password';
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
  }
});

$('btn-save-ai-settings').addEventListener('click', async () => {
  const provider = $('settings-ai-provider').value;
  const model = $('settings-ai-model').value;
  const key = $('settings-ai-key').value.trim();
  
  if (!provider || !model || !key) return;
  
  const statusMsg = $('settings-status-msg');
  statusMsg.className = 'settings-status';
  statusMsg.textContent = 'Salvando...';
  statusMsg.classList.remove('hidden');
  $('btn-save-ai-settings').disabled = true;
  
  try {
    await db.collection('users').doc(state.user.uid).update({
      aiConfig: { provider, model, apiKey: key }
    });
    
    state.aiConfig = { provider, model, apiKey: key };
    $('setup-warning-banner').classList.add('hidden');
    
    statusMsg.classList.add('success');
    statusMsg.textContent = 'Configurações de IA salvas com sucesso!';
    
    updateAiUsageSection();
    
    setTimeout(() => {
      statusMsg.classList.add('hidden');
    }, 4000);
  } catch (err) {
    console.error(err);
    statusMsg.classList.add('error');
    statusMsg.textContent = 'Erro ao salvar. Verifique sua conexão e tente novamente.';
  } finally {
    $('btn-save-ai-settings').disabled = false;
  }
});

$('btn-banner-go-profile').addEventListener('click', () => {
  updateProfileStats();
  showScreen('profile');
  $('settings-ai-provider').focus();
});

/* =====================================================================
   MECÂNICA DE CONFIRMAÇÃO DE CORREÇÃO E INPUTS DO CHAT
   ===================================================================== */

function disableChatInputs(disabled){
  $('text-input').disabled = disabled;
  $('btn-send-text').disabled = disabled;
  $('btn-mic').disabled = disabled;
  
  if (disabled && state.recognizing && recognizer) {
    try { recognizer.stop(); } catch(e) {}
  }
  
  $('input-bar-unified').classList.toggle('disabled-bar', disabled);
}

function renderCorrectionConfirmation(){
  const row = document.createElement('div');
  row.className = 'confirmation-row';
  
  state.correctionsShown = (state.correctionsShown || 0) + 1;
  
  let headerHTML = '';
  let confirmBtnText = 'Continuar ➜';
  
  if (state.correctionsShown === 1) {
    headerHTML = `<p>Leia a correção acima com atenção antes de continuar.</p>`;
    confirmBtnText = 'Entendido, continuar ➜';
  }
  
  function setupActionsUI() {
    row.innerHTML = `
      <div class="confirmation-card">
        ${headerHTML}
        <div class="confirmation-actions">
          <button id="btn-confirm-correction" class="btn-confirm">${confirmBtnText}</button>
          <button id="btn-retry-correction" class="btn-retry">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
              <line x1="12" y1="19" x2="12" y2="22"/>
            </svg>
            Tentar de novo
          </button>
          <button id="btn-disagree-correction" class="btn-disagree">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
            Contestar
          </button>
        </div>
      </div>
    `;
    
    row.querySelector('#btn-confirm-correction').addEventListener('click', () => {
      row.remove();
      revealPendingAiResponse();
    });
    
    row.querySelector('#btn-retry-correction').addEventListener('click', () => {
      row.remove();
      const notes = document.querySelectorAll('.feedback-note');
      if (notes.length > 0) notes[notes.length - 1].remove();
      const userMessages = document.querySelectorAll('.msg-row.user');
      if (userMessages.length > 0) userMessages[userMessages.length - 1].remove();
      state.messages.pop();
      state.pendingAiTurn = null;
      state.pendingUserText = null;
      disableChatInputs(false);
      $('text-input').focus();
    });

    row.querySelector('#btn-disagree-correction').addEventListener('click', () => {
      setupDisagreeUI();
    });
  }

  function setupDisagreeUI() {
    row.innerHTML = `
      <div class="confirmation-card">
        <p>Por que você discorda da correção?</p>
        <div class="feedback-input-container">
          <textarea id="txt-disagree-feedback" placeholder="Explique sua dúvida ou por que acha que está correto (ex: 'Já vi nativos usarem assim' ou 'Eu quis dizer...')" rows="2" class="disagree-textarea"></textarea>
          <div class="confirmation-actions">
            <button id="btn-send-disagree" class="btn-confirm">Enviar</button>
            <button id="btn-cancel-disagree" class="btn-retry">Cancelar</button>
          </div>
        </div>
      </div>
    `;
    
    row.querySelector('#txt-disagree-feedback').focus();
    
    row.querySelector('#btn-cancel-disagree').addEventListener('click', () => {
      setupActionsUI();
    });
    
    row.querySelector('#btn-send-disagree').addEventListener('click', async () => {
      const feedbackText = row.querySelector('#txt-disagree-feedback').value.trim();
      if (!feedbackText) return;
      
      row.remove();
      
      renderUserMessage(feedbackText);
      
      const originalText = state.pendingUserText || "";
      const originalCorrection = state.pendingAiTurn ? state.pendingAiTurn.feedback_pt : "";
      
      const structuredContent = `CONTESTAÇÃO DE CORREÇÃO:
- Minha frase original: "${originalText}"
- Sua correção: "${originalCorrection}"
- Minha contestação: "${feedbackText}"`;
      
      state.messages.push({ role: 'user', content: structuredContent });
      state.disagreementText = feedbackText;
      
      setTyping(true);
      disableChatInputs(true);
      
      try {
        const aiTurn = await callAI(state.messages, state.topic, state.level, false, true);
        setTyping(false);
        
        renderFeedback(aiTurn.feedback_pt);
        renderAiMessage(aiTurn.reply_en, aiTurn.reply_pt || '');
        pushModelMessage(aiTurn.reply_en, aiTurn.feedback_pt, aiTurn.reply_pt || '');
        if (state.audioOn) speak(aiTurn.reply_en);
        
        await appendMessagesToConversation(feedbackText, aiTurn);
        
        state.pendingAiTurn = null;
        state.pendingUserText = null;
        
        disableChatInputs(false);
      } catch (err) {
        setTyping(false);
        disableChatInputs(false);
        if (err.message === 'CONFIG_REQUIRED') {
          renderConfigError();
        } else {
          renderSystemError(err);
        }
        console.error(err);
      }
    });
  }

  $('chat-messages').appendChild(row);
  setupActionsUI();
  scrollChatToBottom();
}

async function revealPendingAiResponse(){
  if (!state.pendingAiTurn) return;
  
  const aiTurn = state.pendingAiTurn;
  const userText = state.pendingUserText;
  
  state.pendingAiTurn = null;
  state.pendingUserText = null;
  
  renderAiMessage(aiTurn.reply_en, aiTurn.reply_pt || '');
  pushModelMessage(aiTurn.reply_en, aiTurn.feedback_pt, aiTurn.reply_pt || '');
  if (state.audioOn) speak(aiTurn.reply_en);
  
  await appendMessagesToConversation(userText, aiTurn);
  disableChatInputs(false);
}

async function handleUserTextCorrection(newText){
  const notes = document.querySelectorAll('.feedback-note');
  if (notes.length > 0) {
    notes[notes.length - 1].remove();
  }
  
  const confirmationRows = document.querySelectorAll('.confirmation-row');
  if (confirmationRows.length > 0) {
    confirmationRows[confirmationRows.length - 1].remove();
  }
  
  const editBtns = document.querySelectorAll('.btn-edit-user-text');
  if (editBtns.length > 0) {
    editBtns[editBtns.length - 1].classList.add('hidden');
  }

  if (state.messages.length > 0) {
    const lastMsg = state.messages[state.messages.length - 1];
    if (lastMsg.role === 'user') {
      lastMsg.content = newText;
    }
  }
  
  setTyping(true);
  disableChatInputs(true);
  
  try {
    const aiTurn = await callAI(state.messages, state.topic, state.level, true);
    setTyping(false);
    
    renderFeedback(aiTurn.feedback_pt);
    state.pendingAiTurn = aiTurn;
    state.pendingUserText = newText;
    renderCorrectionConfirmation();
    
  } catch (err){
    setTyping(false);
    disableChatInputs(false);
    if (err.message === 'CONFIG_REQUIRED') {
      renderConfigError();
    } else {
      renderSystemError(err);
    }
    console.error(err);
  }
}
