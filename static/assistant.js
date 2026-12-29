const chatTab = document.querySelector('#chat-tab');
const searchTab = document.querySelector('#search-tab');
const chatPanel = document.querySelector('#chat-panel');
const searchPanel = document.querySelector('#search-panel');
const messages = document.querySelector('#assistant-messages');
const questionInput = document.querySelector('#assistant-question');
const chatForm = document.querySelector('#assistant-form');
const searchForm = document.querySelector('#assistant-search-form');
const chatHistory = [];
let sending = false;

function selectAssistantTab(search) {
  chatTab.classList.toggle('active', !search);
  searchTab.classList.toggle('active', search);
  chatTab.setAttribute('aria-selected', String(!search));
  searchTab.setAttribute('aria-selected', String(search));
  chatPanel.hidden = search;
  searchPanel.hidden = !search;
}

function addMessage(text, speaker) {
  const message = document.createElement('div');
  message.className = `assistant-message ${speaker}`;
  message.textContent = text;
  messages.append(message);
  messages.scrollTop = messages.scrollHeight;
}

async function sendQuestion(question) {
  const text = question.trim();
  if (!text || sending) return;
  sending = true;
  questionInput.value = '';
  chatForm.querySelector('button').disabled = true;
  addMessage(text, 'student');
  document.querySelector('#assistant-status').textContent = 'Preparing your reply…';
  try {
    const data = await api('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({ question: text, history: chatHistory.slice(-6) })
    });
    addMessage(data.reply, 'bot');
    chatHistory.push({ role: 'user', content: text }, { role: 'assistant', content: data.reply });
    if (chatHistory.length > 6) chatHistory.splice(0, chatHistory.length - 6);
    const status = document.querySelector('#assistant-status');
    if (data.mode === 'local_ai') status.textContent = 'Reply from your local AI model.';
    else status.textContent = 'Basic study tips are active. Start Ollama for AI replies.';
  } catch (error) {
    addMessage(error.message || 'Could not get a reply. Please try again.', 'bot');
    document.querySelector('#assistant-status').textContent = 'Please try again.';
  } finally {
    sending = false;
    chatForm.querySelector('button').disabled = false;
    questionInput.focus();
  }
}

chatTab.addEventListener('click', () => selectAssistantTab(false));
searchTab.addEventListener('click', () => selectAssistantTab(true));
chatForm.addEventListener('submit', event => {
  event.preventDefault();
  sendQuestion(questionInput.value);
});
document.querySelectorAll('[data-question]').forEach(button => {
  button.addEventListener('click', () => sendQuestion(button.dataset.question));
});

searchForm.addEventListener('submit', async event => {
  event.preventDefault();
  const query = document.querySelector('#assistant-query').value.trim();
  if (!query) return;
  const results = document.querySelector('#assistant-results');
  const webLink = document.querySelector('#full-web-search');
  const submit = searchForm.querySelector('button');
  webLink.href = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  webLink.hidden = false;
  results.textContent = 'Searching Wikipedia…';
  submit.disabled = true;
  try {
    const data = await api('/api/assistant/search', {
      method: 'POST',
      body: JSON.stringify({ query })
    });
    results.replaceChildren();
    if (!data.results.length) results.textContent = 'No Wikipedia articles found. Try the wider web link.';
    data.results.forEach(item => {
      const article = document.createElement('article');
      const link = document.createElement('a');
      const snippet = document.createElement('p');
      article.className = 'assistant-result';
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.title;
      snippet.textContent = item.snippet;
      article.append(link, snippet);
      results.append(article);
    });
  } catch (error) {
    results.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});
