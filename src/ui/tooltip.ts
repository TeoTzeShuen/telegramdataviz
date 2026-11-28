// One shared tooltip that follows the cursor.
let el: HTMLDivElement | null = null;

export function showTip(e: MouseEvent, html: string): void {
  if (!el) {
    el = document.createElement('div');
    el.className = 'tip';
    document.body.appendChild(el);
  }
  el.innerHTML = html;
  el.classList.add('on');
  const r = el.getBoundingClientRect();
  let x = e.clientX + 14, y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

export function hideTip(): void {
  el?.classList.remove('on');
}

export const tipRow = (color: string | null, label: string, value: string) =>
  `<div class="r"><span>${color ? `<i class="dot" style="background:${color}"></i>` : ''}${label}</span><span>${value}</span></div>`;
