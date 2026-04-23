let stateRef = null;

export function initClipsPage(state) {
  stateRef = state;
  document.getElementById('refresh-clips').addEventListener('click', refreshClips);
  document.getElementById('open-clips-folder').addEventListener('click', async () => {
    const dir = await window.api.clipsDir();
    window.api.openClip(dir);
  });
  refreshClips();
}

export async function refreshClips() {
  const grid = document.getElementById('clips-grid');
  const empty = document.getElementById('clips-empty');
  grid.innerHTML = '';
  const clips = await window.api.listClips();
  if (!clips.length) { empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');
  for (const c of clips) {
    const card = document.createElement('div');
    card.className = 'clip-card';
    const pnlClass = c.pnl == null ? '' : (c.pnl >= 0 ? 'pnl-pos' : 'pnl-neg');
    const pnlText = c.pnl == null ? '' : `<span class="${pnlClass}">${c.pnl >= 0 ? '+' : ''}${c.pnl}</span>`;
    card.innerHTML = `
      <video src="file:///${c.file.replace(/\\/g,'/')}" controls preload="metadata"></video>
      <div class="clip-body">
        <div class="clip-title">
          <span>${escapeHtml(c.filename)}</span>
          ${pnlText}
        </div>
        <div class="clip-meta">
          <span>${new Date(c.createdAt).toLocaleString()}</span>
          <span>${(c.sizeBytes/1024/1024).toFixed(1)} MB · ${c.trigger}</span>
        </div>
        <input class="input note-in" placeholder="Add a note..." value="${escapeHtml(c.note||'')}" />
        <div class="clip-actions">
          <button class="btn reveal">Reveal</button>
          <button class="btn open">Open</button>
          <button class="btn danger del">Delete</button>
        </div>
      </div>`;
    grid.appendChild(card);
    card.querySelector('.reveal').addEventListener('click', () => window.api.revealClip(c.file));
    card.querySelector('.open').addEventListener('click', () => window.api.openClip(c.file));
    card.querySelector('.del').addEventListener('click', async () => {
      if (!confirm(`Delete ${c.filename}?`)) return;
      await window.api.deleteClip(c.id);
      refreshClips();
    });
    const noteIn = card.querySelector('.note-in');
    noteIn.addEventListener('change', async () => {
      await window.api.updateClip(c.id, { note: noteIn.value });
    });
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
