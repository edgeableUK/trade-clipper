export function initJournalPage() {
  refreshJournal();
}

export async function refreshJournal() {
  const entries = await window.api.listJournal();
  const tbody = document.querySelector('#journal-table tbody');
  const empty = document.getElementById('journal-empty');
  const totalEl = document.getElementById('journal-total');
  tbody.innerHTML = '';
  if (!entries.length) {
    empty.classList.remove('hidden');
    totalEl.textContent = 'Total PnL: —';
    return;
  }
  empty.classList.add('hidden');
  let total = 0;
  for (const e of entries) {
    const tr = document.createElement('tr');
    const pnl = e.pnl;
    const cls = pnl == null ? '' : (pnl >= 0 ? 'pnl-pos' : 'pnl-neg');
    if (typeof pnl === 'number') total += pnl;
    tr.innerHTML = `
      <td>${new Date(e.createdAt).toLocaleString()}</td>
      <td>${fmt(e.startValue)}</td>
      <td>${fmt(e.endValue)}</td>
      <td class="${cls}">${pnl == null ? '—' : (pnl >= 0 ? '+' : '') + pnl}</td>
      <td><input class="input note-in" value="${escapeHtml(e.note||'')}" /></td>
      <td><button class="btn open">Open</button></td>`;
    tbody.appendChild(tr);
    tr.querySelector('.open').addEventListener('click', () => window.api.openClip(e.file));
    tr.querySelector('.note-in').addEventListener('change', async (ev) => {
      await window.api.updateClip(e.clipId, { note: ev.target.value });
    });
  }
  const cls = total >= 0 ? 'pnl-pos' : 'pnl-neg';
  totalEl.innerHTML = `Total PnL: <span class="${cls}">${total >= 0 ? '+' : ''}${Math.round(total*100)/100}</span>`;
}

function fmt(v) { return v == null ? '—' : v; }
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
