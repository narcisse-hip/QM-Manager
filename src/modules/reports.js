// Module Rapports & Analyses : 8 types de rapports + Exports réels PDF, Excel (.xlsx) et CSV
import { APP_NAME } from '../core/constants.js';
import { getDisplayCurrency, notify, ui } from '../core/store.js';
import { esc } from '../core/utils.js';
import { badge, icon, showToast } from '../layout/ui.js';
import { buildReportTable, exportCSV, exportExcel, exportPDF } from '../services/exports.js';
import { computeMetrics } from '../services/metrics.js';

const REPORT_TYPES = [
  { id: 'financial', label: 'Rapport Financier Consolidé' },
  { id: 'sales', label: 'Rapport des Ventes Journalières' },
  { id: 'stores', label: 'Rentabilité par Boutique' },
  { id: 'products', label: 'Rentabilité par Produit' },
  { id: 'expenses', label: 'Rapport des Dépenses' },
  { id: 'purchases', label: 'Rapport des Achats' },
  { id: 'stock', label: 'Rapport des Stocks' },
  { id: 'ads', label: 'Rapport Publicité & ROAS' },
];

export function renderReports(container) {
  const m = computeMetrics();
  const type = ui.reportType || 'financial';
  const table = buildReportTable(type, m);

  container.innerHTML = `
    <div class="toolbar no-print">
      <div class="toolbar-group">
        <select id="report-type-select" class="select select-compact">
          ${REPORT_TYPES.map((r) => `<option value="${r.id}" ${type === r.id ? 'selected' : ''}>${r.label}</option>`).join('')}
        </select>
        ${badge(`Période : ${ui.periodFilter}`, 'primary')}
      </div>
      <div class="toolbar-group">
        <button class="btn btn-secondary" id="btn-export-csv">${icon('file-text')} CSV</button>
        <button class="btn btn-success" id="btn-export-xlsx">${icon('file-spreadsheet')} Excel</button>
        <button class="btn btn-primary" id="btn-export-pdf">${icon('file-down')} PDF</button>
        <button class="btn btn-secondary" id="btn-print">${icon('printer')} Imprimer</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">${APP_NAME} — ${esc(table.title)}</h2>
          <div class="card-sub">Généré le ${new Date().toLocaleString('fr-FR')} • Devise d'affichage : <strong>${getDisplayCurrency()}</strong> • ${table.rows.length} ligne(s)</div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table table-cards">
          <thead>
            <tr>
              ${table.headers.map((h) => `<th>${esc(h)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${
              table.rows.length === 0
                ? `<tr><td colspan="${table.headers.length || 1}" style="text-align:center;padding:32px;color:var(--text-muted)">Aucune donnée disponible pour ce rapport sur la période sélectionnée.</td></tr>`
                : table.rows
                    .map(
                      (row) => `
                  <tr>
                    ${row.map((cell, idx) => `<td data-label="${esc(table.headers[idx] || '')}" class="${idx > 0 ? 'num' : ''}" style="${idx === 0 ? 'font-weight:600' : ''}">${esc(cell)}</td>`).join('')}
                  </tr>
                `
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#report-type-select')?.addEventListener('change', (e) => {
    ui.reportType = e.target.value;
    notify();
  });
  container.querySelector('#btn-export-csv')?.addEventListener('click', () => {
    exportCSV(type, m);
    showToast('Export CSV téléchargé', 'success');
  });
  container.querySelector('#btn-export-xlsx')?.addEventListener('click', () => {
    exportExcel(type, m);
    showToast('Export Excel (.xlsx) téléchargé', 'success');
  });
  container.querySelector('#btn-export-pdf')?.addEventListener('click', () => {
    exportPDF(type, m);
    showToast('Export PDF téléchargé', 'success');
  });
  container.querySelector('#btn-print')?.addEventListener('click', () => window.print());
}
