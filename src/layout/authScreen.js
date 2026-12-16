// Écran d'Authentification sécurisé (Connexion / Inscription Supabase + Configuration Supabase + Accès Démo local)
import qmLogoUrl from '../assets/qm-logo.png';
import { setTheme, ui } from '../core/store.js';
import { esc } from '../core/utils.js';
import {
  getSupabaseConfig,
  saveSupabaseConfig,
  signInWithEmail,
  signUpWithEmail,
} from '../services/supabase.js';
import { icon, refreshIcons } from './ui.js';

export function renderAuthScreen({ onAuthenticated, onContinueLocal }) {
  const root = document.getElementById('app');
  let mode = 'login'; // 'login' | 'signup' | 'config'
  const cfg = getSupabaseConfig();
  if (!cfg.configured) mode = 'config';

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
              <img src="${qmLogoUrl}" alt="QM Manager" style="height:34px;width:auto;object-fit:contain" />
            </div>
            <div class="brand-tagline">Quality Market</div>
            <p style="margin:10px 0 0;font-size:13px;color:var(--text-muted)">
              ${
                mode === 'config'
                  ? 'Connectez votre projet Supabase (PostgreSQL) pour activer le cloud sécurisé.'
                  : mode === 'signup'
                    ? 'Créez votre compte administrateur pour démarrer votre espace.'
                    : 'Connectez-vous à votre espace de gestion multi-boutiques.'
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
                <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:8px;text-align:center">
                  <button type="button" class="btn btn-secondary" id="btn-local-demo" style="width:100%">
                    ${icon('laptop')} Continuer en mode local (sans cloud)
                  </button>
                  <div style="font-size:11.5px;color:var(--text-muted)">
                    Le script SQL des 14 tables est prêt dans <code>supabase/schema.sql</code>.
                  </div>
                </div>
              `
              : `
                ${
                  !currentCfg.fromEnv
                    ? `
                  <div class="tabs" style="width:100%;margin-bottom:16px;justify-content:center">
                    <button type="button" class="tab-btn ${mode === 'login' ? 'active' : ''}" data-auth-mode="login" style="flex:1">Connexion</button>
                    <button type="button" class="tab-btn ${mode === 'signup' ? 'active' : ''}" data-auth-mode="signup" style="flex:1">Créer un compte</button>
                  </div>
                `
                    : `<div style="display:flex;align-items:center;justify-content:center;gap:6px;margin-bottom:16px;font-size:12px;font-weight:600;color:var(--primary-text)">${icon('lock')}<span>Accès privé administrateur</span></div>`
                }

                <form id="auth-form" style="display:flex;flex-direction:column;gap:14px">
                  ${
                    mode === 'signup' && !currentCfg.fromEnv
                      ? `
                    <div>
                      <label class="field-label">Nom complet *</label>
                      <input required name="fullName" class="input" placeholder="ex: Narcisse" />
                    </div>
                  `
                      : ''
                  }
                  <div>
                    <label class="field-label">Adresse email *</label>
                    <input required type="email" name="email" class="input" placeholder="vous@entreprise.com" autocomplete="email" />
                  </div>
                  <div>
                    <label class="field-label">Mot de passe *</label>
                    <input required type="password" minlength="6" name="password" class="input" placeholder="••••••••" autocomplete="current-password" />
                  </div>
                  <button type="submit" class="btn btn-primary" id="auth-submit-btn" style="width:100%;padding:11px">
                    ${mode === 'signup' && !currentCfg.fromEnv ? 'Créer mon espace' : 'Se connecter'}
                  </button>
                </form>

                ${
                  !currentCfg.fromEnv
                    ? `
                  <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                    <button type="button" class="btn btn-ghost btn-sm" id="btn-edit-sb">${icon('database')} Configurer Supabase</button>
                    <button type="button" class="btn btn-ghost btn-sm" id="btn-local-demo">Mode local</button>
                  </div>
                `
                    : ''
                }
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

    root.querySelectorAll('[data-auth-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        mode = b.dataset.authMode;
        draw();
      })
    );

    root.querySelector('#btn-edit-sb')?.addEventListener('click', () => {
      mode = 'config';
      draw();
    });

    root.querySelector('#btn-local-demo')?.addEventListener('click', () => {
      onContinueLocal();
    });

    root.querySelector('#sb-cfg-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      saveSupabaseConfig(fd.get('url'), fd.get('anonKey'));
      mode = 'login';
      draw('', 'Projet Supabase enregistré ! Connectez-vous ou créez votre compte.');
    });

    root.querySelector('#auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = root.querySelector('#auth-submit-btn');
      const fd = new FormData(e.target);
      const email = String(fd.get('email') || '').trim();
      const password = String(fd.get('password') || '');
      const fullName = String(fd.get('fullName') || '').trim();

      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Connexion en cours...';
      }
      try {
        if (mode === 'signup') {
          const res = await signUpWithEmail(email, password, fullName);
          if (res?.session) {
            onAuthenticated(res.session);
          } else {
            mode = 'login';
            draw('', 'Compte créé ! Vérifiez votre boîte mail pour confirmer puis connectez-vous.');
          }
        } else {
          const session = await signInWithEmail(email, password);
          onAuthenticated(session);
        }
      } catch (err) {
        draw(err?.message || 'Identifiants incorrects ou erreur de connexion.');
      }
    });
  };

  draw();
}
