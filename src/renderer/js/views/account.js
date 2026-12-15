// First screen: Sign in / Register the club account. Always in English (the language is chosen
// right after). The same account opens on every computer and phone of the club, so secretaries,
// coaches and the owner all work on the same data.
import { icon, $, $$ } from '../lib/ui.js';
import { esc } from '../lib/format.js';
import * as cloud from '../lib/cloud.js';
import { playTutorial } from './tutorial.js';

export function runAccountGate({ hasLocalData = false } = {}) {
  return new Promise(resolve => {
    const st = { mode: 'home', busy: false, error: '', email: '', name: '' };
    const root = document.createElement('div');
    root.className = 'rgn acc';
    root.setAttribute('data-no-tr', '');
    document.body.appendChild(root);

    const field = (id, label, type, ph, val = '', extra = '') => `<label class="acc-field"><span>${label}</span>
      <div class="acc-input">${icon(type === 'password' ? 'lock' : type === 'email' ? 'mail' : 'building-2', 17)}<input id="${id}" type="${type}" placeholder="${esc(ph)}" value="${esc(val)}" ${extra}>
      ${type === 'password' ? `<button type="button" class="acc-eye" data-eye="${id}" aria-label="Show password">${icon('eye', 17)}</button>` : ''}</div></label>`;

    const draw = () => {
      let body;
      if (st.mode === 'home') {
        body = `<div class="rgn-card acc-card">
          <div class="acc-hero"><img src="assets/logo.svg" alt=""><div><h1>Welcome to Athlos</h1>
          <p class="rgn-lead">The all-in-one software for sports clubs. One club account works on every computer and phone of your team, always in sync.</p></div></div>
          <div class="acc-choices">
            <button class="acc-choice" id="goLogin"><span class="acc-ico">${icon('log-in', 26)}</span><b>Sign in</b><small>Your club already has an account: open it on this device.</small>${icon('arrow-right', 20)}</button>
            <button class="acc-choice alt" id="goRegister"><span class="acc-ico">${icon('user-plus', 26)}</span><b>Register</b><small>Create the account of a new club or gym.</small>${icon('arrow-right', 20)}</button>
          </div>
          <button class="acc-video" id="tutorial"><span class="acc-play">${icon('play', 22)}</span><span><b>Watch the video tutorial</b><small>How Athlos works, step by step (2 min)</small></span></button>
          <div class="acc-foot"><button class="acc-link" id="offline">Use offline on this device only</button></div>
        </div>`;
      } else if (st.mode === 'login') {
        body = `<form class="rgn-card acc-card acc-form" id="form" autocomplete="on">
          <button type="button" class="acc-back" id="back">${icon('arrow-left', 18)}Back</button>
          <h1>Sign in</h1>
          <p class="rgn-lead">Use the email and password of your club account. Every device signed in with it shares the same data in real time.</p>
          ${field('email', 'Email', 'email', 'club@example.com', st.email, 'autocomplete="username" required')}
          ${field('pw', 'Password', 'password', 'Your password', '', 'autocomplete="current-password" required')}
          ${hasLocalData ? `<p class="acc-warn">${icon('triangle-alert', 16)}This device already has data. After signing in it will show the club account's data (a backup of the current data is saved first).</p>` : ''}
          <p class="acc-err" id="err">${esc(st.error)}</p>
          <div class="rgn-foot"><button class="btn primary lg" id="submit" type="submit">${icon('log-in', 18)}Sign in</button></div>
        </form>`;
      } else {
        body = `<form class="rgn-card acc-card acc-form" id="form" autocomplete="on">
          <button type="button" class="acc-back" id="back">${icon('arrow-left', 18)}Back</button>
          <h1>Register your club</h1>
          <p class="rgn-lead">Create one account for the whole club. Then sign in with the same email on all your computers and phones.</p>
          ${field('name', 'Club or gym name', 'text', 'e.g. Athletic Club', st.name, 'required maxlength="120"')}
          ${field('email', 'Email', 'email', 'club@example.com', st.email, 'autocomplete="username" required')}
          <div class="acc-two">
            ${field('pw', 'Password', 'password', 'At least 6 characters', '', 'autocomplete="new-password" required minlength="6"')}
            ${field('pw2', 'Repeat password', 'password', 'Repeat the password', '', 'autocomplete="new-password" required minlength="6"')}
          </div>
          ${hasLocalData ? `<p class="acc-note">${icon('cloud-upload', 16)}The data already on this device will be uploaded to the new account.</p>` : ''}
          <p class="acc-err" id="err">${esc(st.error)}</p>
          <div class="rgn-foot"><button class="btn primary lg" id="submit" type="submit">${icon('rocket', 18)}Create account</button></div>
        </form>`;
      }
      root.innerHTML = `<div class="rgn-bg"></div><div class="rgn-drag"></div>
        <div class="rgn-top"><img src="assets/logo.svg" alt=""><b>Athlos</b></div>
        <div class="rgn-body">${body}</div>`;
      bind();
    };

    const finish = res => {
      root.classList.add('out');
      setTimeout(() => root.remove(), 500);
      resolve(res);
    };

    const bind = () => {
      const q = sel => $(sel, root);
      if (q('#goLogin')) q('#goLogin').onclick = () => { st.mode = 'login'; st.error = ''; draw(); setTimeout(() => q('#email').focus(), 60); };
      if (q('#goRegister')) q('#goRegister').onclick = () => { st.mode = 'register'; st.error = ''; draw(); setTimeout(() => q('#name').focus(), 60); };
      if (q('#tutorial')) q('#tutorial').onclick = () => playTutorial();
      if (q('#offline')) q('#offline').onclick = () => finish({ mode: 'offline' });
      if (q('#back')) q('#back').onclick = () => { st.mode = 'home'; st.error = ''; draw(); };
      $$('[data-eye]', root).forEach(b => {
        b.onclick = () => {
          const inp = q('#' + b.dataset.eye);
          inp.type = inp.type === 'password' ? 'text' : 'password';
          b.innerHTML = icon(inp.type === 'password' ? 'eye' : 'eye-off', 17);
        };
      });
      const form = q('#form');
      if (!form) return;
      form.onsubmit = async e => {
        e.preventDefault();
        if (st.busy) return;
        const email = q('#email').value.trim();
        const pw = q('#pw').value;
        st.email = email;
        const err = q('#err');
        const fail = msg => { err.textContent = msg; err.classList.remove('shake'); void err.offsetWidth; err.classList.add('shake'); };
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('Enter a valid email address.');
        if (pw.length < 6) return fail('The password must be at least 6 characters.');
        let name = '';
        if (st.mode === 'register') {
          name = q('#name').value.trim();
          st.name = name;
          if (!name) return fail('Enter the name of your club.');
          if (pw !== q('#pw2').value) return fail('The two passwords are different.');
        }
        st.busy = true;
        const btn = q('#submit');
        const label = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = `<span class="acc-spin"></span>${st.mode === 'register' ? 'Creating account…' : 'Signing in…'}`;
        err.textContent = '';
        try {
          const acc = st.mode === 'register' ? await cloud.register(name, email, pw) : await cloud.login(email, pw);
          finish({ mode: st.mode, account: { token: acc.token, gymId: acc.gymId, name: acc.name, email: acc.email, since: new Date().toISOString() } });
        } catch (ex) {
          fail(cloud.errorText(ex));
          btn.disabled = false;
          btn.innerHTML = label;
        } finally {
          st.busy = false;
        }
      };
    };

    draw();
  });
}
