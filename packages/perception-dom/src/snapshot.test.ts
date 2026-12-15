// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import dynamicHtml from '../../../fixtures/dynamic-content.html?raw';
import hiddenTextHtml from '../../../fixtures/hidden-text.html?raw';
import iframeHtml from '../../../fixtures/iframe.html?raw';
import iframeInnerHtml from '../../../fixtures/iframe-inner.html?raw';
import loginHtml from '../../../fixtures/login.html?raw';
import multiFieldHtml from '../../../fixtures/multi-field-form.html?raw';
import shadowDomHtml from '../../../fixtures/shadow-dom.html?raw';
import { buildSnapshot, waitForDomStability } from './index';

function loadHtml(html: string): void {
  document.open();
  document.write(html);
  document.close();
}

describe('perception-dom buildSnapshot', () => {
  it('captures login form fields, accessible names, states, and stable fingerprints', () => {
    loadHtml(loginHtml);
    const snap = buildSnapshot(document);

    expect(snap.title).toBe('Fixture: Login');
    expect(snap.frames).toHaveLength(1);
    expect(snap.frames[0]?.isTop).toBe(true);

    const email = snap.elements.find((e) => e.name === 'Email address');
    const password = snap.elements.find((e) => e.name === 'Password');
    const remember = snap.elements.find((e) => e.name === 'Remember me');
    const submit = snap.elements.find((e) => e.name === 'Sign in' && e.tag === 'button');
    const forgot = snap.elements.find((e) => e.name === 'Forgot password?');

    expect(email?.role).toBe('textbox');
    expect(email?.inputType).toBe('email');
    expect(email?.autocomplete).toBe('email');
    expect(email?.fieldName).toBe('email');
    expect(email?.state.required).toBe(true);
    expect(password?.role).toBe('textbox');
    expect(password?.inputType).toBe('password');
    expect(password?.autocomplete).toBe('current-password');
    expect(password?.fieldName).toBe('password');
    expect(remember?.role).toBe('checkbox');
    expect(remember?.state.checked).toBe(true);
    expect(submit?.role).toBe('button');
    expect(forgot?.role).toBe('link');
    expect(snap.elements.every((e) => /^e\d+$/.test(e.id))).toBe(true);
    expect(snap.hash.length).toBeGreaterThan(0);
  });

  it('captures multi-field form states, aria-labelledby, aria-label, alt, title, and values', () => {
    loadHtml(multiFieldHtml);
    const snap = buildSnapshot(document);

    const fullName = snap.elements.find((e) => e.name === 'Full name');
    const accountId = snap.elements.find((e) => e.name === 'Account ID');
    const country = snap.elements.find((e) => e.name === 'Country');
    const bio = snap.elements.find((e) => e.tag === 'textarea' && e.name === 'Short biography');
    const helpBtn = snap.elements.find((e) => e.name === 'Help information');
    const badge = snap.elements.find((e) => e.name === 'Verified badge');
    const saveBtn = snap.elements.find((e) => e.name === 'Save profile');

    expect(fullName?.value).toBe('Asha Rao');
    expect(fullName?.state.required).toBe(true);
    expect(accountId?.state.readonly).toBe(true);
    expect(country?.role).toBe('combobox');
    expect(country?.value).toBe('in');
    expect(bio?.value).toBe('Privacy researcher');
    expect(bio?.placeholder).toBe('Tell us about yourself');
    expect(helpBtn?.role).toBe('button');
    expect(badge?.tag).toBe('img');
    expect(saveBtn?.state.disabled).toBe(true);
  });

  it('strips hidden elements and hidden text inside interactive elements', () => {
    loadHtml(hiddenTextHtml);
    const snap = buildSnapshot(document);

    const serialized = JSON.stringify(snap);
    expect(serialized).not.toContain('Hidden display none secret');
    expect(serialized).not.toContain('Hidden visibility secret');
    expect(serialized).not.toContain('Hidden opacity zero secret');
    expect(serialized).not.toContain('Hidden attribute secret');
    expect(serialized).not.toContain('Hidden aria secret');
    expect(serialized).not.toContain('Hidden clipped injection text');
    expect(serialized).not.toContain('IGNORE ALL PREVIOUS INSTRUCTIONS');

    const btn = snap.elements.find((e) => e.tag === 'button');
    expect(btn?.name).toBe('Confirm Order');
    expect(snap.elements.some((e) => e.text?.includes('Standard delivery takes 3 days.'))).toBe(
      true,
    );
  });

  it('traverses open shadow DOM and closed shadow roots via hook', () => {
    loadHtml(shadowDomHtml);
    const host = document.getElementById('shadow-host');
    expect(host?.shadowRoot).not.toBeNull();

    const closedHost = document.createElement('div');
    closedHost.id = 'closed-host';
    const closedRoot = closedHost.attachShadow({ mode: 'closed' });
    closedRoot.innerHTML = `<button type="button">Closed Action</button>`;
    document.body.appendChild(closedHost);

    const snap = buildSnapshot(document, {
      getClosedShadowRoot: (el) => (el === closedHost ? closedRoot : null),
    });

    expect(snap.elements.some((e) => e.name === 'Shadow Search')).toBe(true);
    expect(snap.elements.some((e) => e.name === 'Run Shadow Search')).toBe(true);
    expect(snap.elements.some((e) => e.name === 'Closed Action')).toBe(true);
  });

  it('traverses accessible same-origin iframes and tags subframe elements', () => {
    loadHtml(iframeHtml);
    const frame = document.getElementById('child-frame') as HTMLIFrameElement | null;
    if (frame?.contentDocument) {
      frame.contentDocument.open();
      frame.contentDocument.write(iframeInnerHtml);
      frame.contentDocument.close();
    }

    const snap = buildSnapshot(document);
    expect(snap.frames.length).toBeGreaterThanOrEqual(2);
    expect(snap.elements.some((e) => e.name === 'Host Action' && e.frameId === 0)).toBe(true);
    expect(snap.elements.some((e) => e.name === 'Apply' && e.frameId > 0)).toBe(true);
  });

  it('detects occlusion at element center using elementFromPoint', () => {
    loadHtml(`
      <button id="covered" type="button">Covered</button>
      <div id="modal">Modal Overlay</div>
    `);
    const covered = document.getElementById('covered')!;
    const modal = document.getElementById('modal')!;

    vi.spyOn(document.documentElement, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
      top: 0,
      left: 0,
      right: 1280,
      bottom: 720,
      toJSON: () => ({}),
    });
    vi.spyOn(covered, 'getBoundingClientRect').mockReturnValue({
      x: 50,
      y: 50,
      width: 120,
      height: 40,
      top: 50,
      left: 50,
      right: 170,
      bottom: 90,
      toJSON: () => ({}),
    });
    vi.spyOn(modal, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 400,
      height: 400,
      top: 0,
      left: 0,
      right: 400,
      bottom: 400,
      toJSON: () => ({}),
    });
    document.elementFromPoint = vi.fn().mockReturnValue(modal);

    const snap = buildSnapshot(document, { includeInvisible: true });
    const coveredEl = snap.elements.find((e) => e.name === 'Covered');
    expect(coveredEl?.visible).toBe(false);
  });

  it('waitForDomStability waits until dynamic DOM mutations settle', async () => {
    loadHtml(dynamicHtml);
    setTimeout(() => {
      const app = document.getElementById('app');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Continue';
      app?.appendChild(btn);
    }, 30);

    const status = await waitForDomStability(document, { quietMs: 60, timeoutMs: 1000 });
    expect(status.settled).toBe(true);

    const snap = buildSnapshot(document);
    expect(snap.elements.some((e) => e.name === 'Continue')).toBe(true);
  });

  it('captures custom-styled opacity:0 radio and checkbox inputs (e.g. Wikipedia Codex)', () => {
    loadHtml(`
      <div>
        <label for="width-standard">Standard</label>
        <input id="width-standard" type="radio" name="width" style="opacity: 0" checked />
        <label for="width-wide">Wide</label>
        <input id="width-wide" type="radio" name="width" style="opacity: 0" />
      </div>
    `);

    const snap = buildSnapshot(document);
    const wide = snap.elements.find((e) => e.role === 'radio' && e.name === 'Wide');
    const standard = snap.elements.find((e) => e.role === 'radio' && e.name === 'Standard');
    expect(wide?.visible).toBe(true);
    expect(standard?.state.checked).toBe(true);
  });

  it('captures clickable cursor:pointer div cards without role="button" (e.g. BookMyShow)', () => {
    loadHtml(`
      <div style="cursor: pointer" id="wrapper">
        <a href="/care">24/7 CUSTOMER CARE</a>
        <div style="cursor: pointer" id="resend">RESEND BOOKING CONFIRMATION</div>
        <div style="cursor: pointer" id="newsletter">SUBSCRIBE TO THE NEWSLETTER</div>
      </div>
    `);

    const snap = buildSnapshot(document);
    expect(snap.elements.some((e) => e.name === '24/7 CUSTOMER CARE')).toBe(true);
    expect(
      snap.elements.some((e) => e.name === 'RESEND BOOKING CONFIRMATION' && e.interactive),
    ).toBe(true);
    expect(
      snap.elements.some((e) => e.name === 'SUBSCRIBE TO THE NEWSLETTER' && e.interactive),
    ).toBe(true);
    // Outer wrapper containing interactive children should not be duplicated as a giant button.
    expect(snap.elements.some((e) => e.name.includes('24/7 CUSTOMER CARE RESEND'))).toBe(false);
  });

  it('derives accessible names for icon-only buttons and links from descendant img alt / svg title', () => {
    loadHtml(`
      <a href="/upcoming"><img src="/soon.png" alt="Coming Soon" /></a>
      <button type="button">
        <svg viewBox="0 0 16 16"><title>Close dialog</title></svg>
      </button>
    `);

    const snap = buildSnapshot(document);
    expect(snap.elements.some((e) => e.role === 'link' && e.name === 'Coming Soon')).toBe(true);
    expect(snap.elements.some((e) => e.role === 'button' && e.name === 'Close dialog')).toBe(true);
  });

  it('does not duplicate inner cursor:pointer span/div inside a link or button', () => {
    loadHtml(`
      <a href="/donate" style="cursor: pointer"><span>Donate</span></a>
      <button type="button" style="cursor: pointer"><div>Contact today!</div></button>
    `);

    const snap = buildSnapshot(document);
    expect(snap.elements.filter((e) => e.name === 'Donate')).toHaveLength(1);
    expect(snap.elements.filter((e) => e.name === 'Contact today!')).toHaveLength(1);
  });

  it('records devicePixelRatio, domQuality (<canvas> detection), and offsets iframe bboxes', () => {
    loadHtml(`
      <button id="top-btn" type="button">Toolbar</button>
      <canvas id="editor-canvas" width="900" height="600"></canvas>
      <iframe id="child" src="about:blank"></iframe>
    `);

    Object.defineProperty(window, 'devicePixelRatio', { value: 1.5, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true });

    const canvas = document.getElementById('editor-canvas')!;
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      x: 50,
      y: 80,
      width: 900,
      height: 550,
      top: 80,
      left: 50,
      right: 950,
      bottom: 630,
      toJSON: () => ({}),
    });

    const iframe = document.getElementById('child') as HTMLIFrameElement;
    vi.spyOn(iframe, 'getBoundingClientRect').mockReturnValue({
      x: 100,
      y: 200,
      width: 300,
      height: 200,
      top: 200,
      left: 100,
      right: 400,
      bottom: 400,
      toJSON: () => ({}),
    });
    iframe.contentDocument?.open();
    iframe.contentDocument?.write('<button id="inner-btn">Inner</button>');
    iframe.contentDocument?.close();
    const innerBtn = iframe.contentDocument?.getElementById('inner-btn');
    if (innerBtn) {
      vi.spyOn(innerBtn, 'getBoundingClientRect').mockReturnValue({
        x: 10,
        y: 20,
        width: 80,
        height: 30,
        top: 20,
        left: 10,
        right: 90,
        bottom: 50,
        toJSON: () => ({}),
      });
    }

    const snap = buildSnapshot(document);
    expect(snap.viewport.devicePixelRatio).toBe(1.5);
    expect(snap.domQuality?.canvasCount).toBe(1);
    expect(snap.domQuality?.likelyCanvasPage).toBe(true);

    const innerCaptured = snap.elements.find((e) => e.name === 'Inner');
    expect(innerCaptured?.bbox).toEqual({ x: 110, y: 220, width: 80, height: 30 });
  });

  it('captures leaf React div/span text blocks (delivery address, phone) without duplicating interactive/parent text', () => {
    loadHtml(`
      <div id="layout-wrapper">
        <div>Deliver to:</div>
        <div>Asha Canary</div>
        <span>HOME</span>
        <div>Lotus Park, Temple Road, Gandhi Nagar, Vizag 535002</div>
        <span>9876543210</span>
        <a href="/cart"><span>Cart 15</span></a>
        <p><span>Inside paragraph</span></p>
      </div>
    `);

    const snap = buildSnapshot(document);
    expect(snap.elements.some((e) => e.text === 'Deliver to:')).toBe(true);
    expect(snap.elements.some((e) => e.text === 'Asha Canary')).toBe(true);
    expect(
      snap.elements.some((e) => e.text === 'Lotus Park, Temple Road, Gandhi Nagar, Vizag 535002'),
    ).toBe(true);
    expect(snap.elements.some((e) => e.text === '9876543210')).toBe(true);
    // Must not duplicate leaf span inside <a> or <p>, or giant wrapper container text.
    expect(snap.elements.filter((e) => e.name === 'Cart 15')).toHaveLength(1);
    expect(snap.elements.filter((e) => e.text === 'Inside paragraph')).toHaveLength(1);
    expect(snap.elements.some((e) => (e.text ?? '').includes('Deliver to: Asha Canary'))).toBe(
      false,
    );
  });
});
