// Écran d'Authentification strictement privé (Compte administrateur unique — aucune inscription publique)
import logoDarkUrl from '../assets/logo-dark.png';
import logoLightUrl from '../assets/logo-light.png';
import { setTheme, ui } from '../core/store.js';
import { esc } from '../core/utils.js';
import {
  getSupabaseConfig,
  saveSupabaseConfig,
  signInWithEmail,
} from '../services/supabase.js';
import { icon, refreshIcons } from './ui.js';

export function renderAuthScreen({ onAuthenticated, onContinueLocal }) {
  const root = document.getElementById('app');
  const cfg = getSupabaseConfig();
  let mode = cfg.configured ? 'login' : 'config';

  const draw = (errorMsg = '', infoMsg = '') => {
    const currentCfg = getSupabaseConfig();
    root.innerHTML = `
      <div class="auth-page">
        <div class="auth-topbar">
          <button class="circle-btn" id="auth-theme-btn" title="Changer le thème">${icon(ui.theme === 'dark' ? 'sun' : 'moon')}</button>
        </div>

        <div class="card auth-card">
          <div style="display:flex;flex-direction:column;align-items:center;text-align:center;margin-bottom:22px">
            <div class="brand-logo-wrap" style="margin-bottom:6px">
              <img src="${logoLightUrl}" alt="Q Manager" class="logo-light" style="height:30px;width:auto;object-fit:contain" />
              <img src="${logoDarkUrl}" alt="Q Manager" class="logo-dark" style="height:30px;width:auto;object-fit:contain" />
            </div>
            <div class="brand-tagline">By Quality Market</div>
            <p style="margin:10px 0 0;font-size:13px;color:var(--text-muted)">
              ${
                mode === 'config'
                  ? 'Connectez votre projet Supabase (PostgreSQL) pour activer votre espace privé.'
                  : 'Connectez-vous à votre espace administrateur.'
              }
            </p>
          </div>

          ${
            errorMsg
              ? `<div style="padding:10px 14px;border-radius:12px;background:var(--danger-soft);color:var(--danger);font-size:12.5px;font-weight:600;margin-bottom:14px">${esc(errorMsg)}</div>`
              : ''
          }
          ${
            infoMsg
              ? `<div style="padding:10px 14px;border-radius:12px;background:var(--success-soft);color:var(--success);font-size:12.5px;font-weight:600;margin-bottom:14px">${esc(infoMsg)}</div>`
              : ''
          }

          ${
            mode === 'config'
              ? `
                <form id="sb-cfg-form" style="display:flex;flex-direction:column;gap:14px">
                  <div>
                    <label class="field-label">URL du projet Supabase *</label>
                    <input required type="url" name="url" class="input" value="${esc(currentCfg.url)}" placeholder="https://xxxxx.supabase.co" />
                  </div>
                  <div>
                    <label class="field-label">Clé publique Anon (anon key) *</label>
                    <input required name="anonKey" class="input" value="${esc(currentCfg.anonKey)}" placeholder="eyJhbGciOiJIUzI1NiIs..." />
                  </div>
                  <button type="submit" class="btn btn-primary" style="width:100%;padding:11px">Enregistrer & Connecter Supabase</button>
                </form>
                <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border);text-align:center">
                  <button type="button" class="btn btn-secondary" id="btn-local-demo" style="width:100%">
                    ${icon('laptop')} Continuer en mode local
                  </button>
                </div>
              `
              : `
                <div style="display:flex;align-items:center;justify-content:center;gap:6px;margin-bottom:16px;font-size:12px;font-weight:600;color:var(--primary-text)">
                  ${icon('lock')}<span>Accès privé administrateur</span>
                </div>

                <form id="auth-form" style="display:flex;flex-direction:column;gap:14px">
                  <div>
                    <label class="field-label">Adresse email *</label>
                    <input required type="email" name="email" class="input" placeholder="vous@entreprise.com" autocomplete="email" />
                  </div>
                  <div>
                    <label class="field-label">Mot de passe *</label>
                    <input required type="password" minlength="6" name="password" class="input" placeholder="••••••••" autocomplete="current-password" />
                  </div>
                  <button type="submit" class="btn btn-primary" id="auth-submit-btn" style="width:100%;padding:11px">
                    Se connecter
                  </button>
                </form>
              `
          }
        </div>
      </div>
    `;

    refreshIcons(root);

    root.querySelector('#auth-theme-btn')?.addEventListener('click', () => {
      setTheme(ui.theme === 'dark' ? 'light' : 'dark');
      draw(errorMsg, infoMsg);
    });

    root.querySelector('#btn-local-demo')?.addEventListener('click', () => {
      onContinueLocal();
    });

    root.querySelector('#sb-cfg-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      saveSupabaseConfig(fd.get('url'), fd.get('anonKey'));
      mode = 'login';
      draw('', 'Projet Supabase enregistré ! Connectez-vous avec votre compte administrateur.');
    });

    root.querySelector('#auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = root.querySelector('#auth-submit-btn');
      const fd = new FormData(e.target);
      const email = String(fd.get('email') || '').trim();
      const password = String(fd.get('password') || '');

      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Connexion en cours...';
      }
      try {
        const session = await signInWithEmail(email, password);
        onAuthenticated(session);
      } catch (err) {
        draw(err?.message || 'Identifiants incorrects ou accès refusé.');
      }
    });
  };

  draw();
}
