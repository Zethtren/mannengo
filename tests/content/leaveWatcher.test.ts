import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { watchPointerLeave } from '../../src/content/leaveWatcher';

function setup() {
  document.body.innerHTML = '';
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  const inner = document.createElement('span');
  root.appendChild(inner);
  const page = document.createElement('div');
  document.body.append(host, page);
  return { host, inner, page };
}
const move = (target: Element) => target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true }));

describe('watchPointerLeave', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('fires once after the pointer stays outside the host for the grace period', () => {
    const { host, page } = setup();
    const onLeave = vi.fn();
    watchPointerLeave(document, host, 250, onLeave);
    move(page);
    vi.advanceTimersByTime(249);
    expect(onLeave).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLeave).toHaveBeenCalledTimes(1);
    move(page); vi.advanceTimersByTime(500);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('coming back inside (overlay or popup) within the grace period cancels it', () => {
    const { host, inner, page } = setup();
    const onLeave = vi.fn();
    watchPointerLeave(document, host, 250, onLeave);
    move(page); vi.advanceTimersByTime(200);
    move(inner); vi.advanceTimersByTime(500);
    expect(onLeave).not.toHaveBeenCalled();
  });

  it('leaving the window counts as outside', () => {
    const { host } = setup();
    const onLeave = vi.fn();
    watchPointerLeave(document, host, 250, onLeave);
    document.documentElement.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: null }));
    vi.advanceTimersByTime(250);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('stop() cancels a pending leave', () => {
    const { host, page } = setup();
    const onLeave = vi.fn();
    const stop = watchPointerLeave(document, host, 250, onLeave);
    move(page); stop(); vi.advanceTimersByTime(500);
    expect(onLeave).not.toHaveBeenCalled();
  });
});
