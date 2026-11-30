const dateInput = document.querySelector('#sheet-date');
const historyButton = document.querySelector('#open-history');
const table = document.querySelector('.sheet-scroll');
const rows = document.querySelector('#sheet-rows');
const template = document.querySelector('#row-template');
const status = document.querySelector('#sheet-status');
const total = document.querySelector('#grand-total');
const saveButton = document.querySelector('#save-sheet');
const historyDialog = document.querySelector('#history');
const historyYear = document.querySelector('#history-year');
const historyMonth = document.querySelector('#history-month');
const historyStatus = document.querySelector('#history-status');
const historyDays = document.querySelector('#history-days');
const layout = document.querySelector('.layout');

const numberFormat = new Intl.NumberFormat('es-CO');
const dayFormat = new Intl.DateTimeFormat('es-CO', { dateStyle: 'full' });
const monthFormat = new Intl.DateTimeFormat('es-CO', { month: 'long' });
const decimalPattern = /^\d{1,12}(?:\.\d+)?$/;
const quantityScale = 3;
const priceScale = 2;
const totalScale = quantityScale + priceScale;
let currentDate;
let savedCount = 0;
let dirty = false;
let busy = false;
let historyRequest;

function localDate() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

function displayDecimal(value) {
  return value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');
}

function parseDecimal(entered, scale) {
  let value = entered.trim().replace(/[\s\u00a0]/g, '');
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(value)) {
    value = value.replaceAll('.', '');
  }
  value = value.replace(',', '.').replace(/^0+(?=\d)/, '');
  if (!decimalPattern.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > scale) return null;
  return { value, scaled: BigInt(whole + fraction.padEnd(scale, '0')) };
}

function formatMoney(value) {
  const [whole, fraction = ''] = value.split('.');
  const decimal = fraction.replace(/0+$/, '');
  return `$ ${numberFormat.format(BigInt(whole))}${decimal ? ',' + decimal : ''}`;
}

function formatScaledMoney(scaled) {
  const digits = scaled.toString().padStart(totalScale + 1, '0');
  return formatMoney(`${digits.slice(0, -totalScale)}.${digits.slice(-totalScale)}`);
}

async function api(path, options) {
  const response = await fetch(path, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'No se pudo completar la operación.');
  return body;
}

function say(message, error = false) {
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

function setBusy(value) {
  busy = value;
  dateInput.disabled = value;
  historyButton.disabled = value;
  rows.inert = value;
  saveButton.disabled = value || !dirty;
  table.setAttribute('aria-busy', String(value));
}

function draw(sheet) {
  const existing = new Map(sheet.compras.map((purchase) => [purchase.productoId, purchase]));
  const fragment = document.createDocumentFragment();
  for (const product of sheet.productos) {
    const row = template.content.firstElementChild.cloneNode(true);
    row.dataset.id = product.id;
    row.querySelector('th').textContent = product.nombre;
    const quantity = row.querySelector('.quantity-input');
    const measure = row.querySelector('.measure-input');
    const price = row.querySelector('.price-input');
    quantity.setAttribute('aria-label', `Cantidad de ${product.nombre}`);
    measure.setAttribute('aria-label', `Medida de ${product.nombre}`);
    price.setAttribute('aria-label', `Precio unitario de ${product.nombre}`);
    const purchase = existing.get(product.id);
    if (purchase) {
      quantity.value = displayDecimal(purchase.cantidad);
      measure.value = purchase.medida;
      price.value = displayDecimal(purchase.precioUnitario);
      row.querySelector('.row-total').textContent = formatMoney(purchase.total);
    }
    fragment.append(row);
  }
  rows.replaceChildren(fragment);
  total.value = formatMoney(sheet.granTotal);
  savedCount = sheet.compras.length;
}

function readEdits() {
  const purchases = [];
  let invalid = false;
  let incomplete = 0;
  let grandTotal = 0n;
  for (const row of rows.rows) {
    const quantityInput = row.querySelector('.quantity-input');
    const measure = row.querySelector('.measure-input').value;
    const priceInput = row.querySelector('.price-input');
    const hasQuantity = quantityInput.value.trim() !== '';
    const hasPrice = priceInput.value.trim() !== '';
    const quantity = parseDecimal(quantityInput.value, quantityScale);
    const price = parseDecimal(priceInput.value, priceScale);
    const badQuantity = hasQuantity && (!quantity || quantity.scaled <= 0n);
    const badPrice = hasPrice && !price;
    quantityInput.setAttribute('aria-invalid', String(badQuantity));
    priceInput.setAttribute('aria-invalid', String(badPrice));
    const cellTotal = row.querySelector('.row-total');
    cellTotal.textContent = '—';

    if (badQuantity || badPrice) invalid = true;
    if (quantity?.scaled > 0n && measure && price) {
      const lineTotal = quantity.scaled * price.scaled;
      cellTotal.textContent = formatScaledMoney(lineTotal);
      grandTotal += lineTotal;
      purchases.push({
        productoId: Number(row.dataset.id),
        cantidad: quantity.value,
        medida: measure,
        precioUnitario: price.value,
      });
    } else if (hasQuantity || measure || hasPrice) {
      incomplete++;
    }
  }
  total.value = formatScaledMoney(grandTotal);
  return { purchases, invalid, incomplete };
}

function editStatus(edits) {
  if (edits.invalid) {
    say('Revisa las cantidades y los precios marcados.', true);
  } else if (edits.incomplete) {
    say(edits.purchases.length === 1 ? 'Se guardará 1 renglón completo.'
      : `Se guardarán ${edits.purchases.length} renglones completos.`);
  } else {
    say('Cambios pendientes de guardar.');
  }
}

async function openDate(date) {
  if (!date || busy || date === currentDate) return;
  if (dirty && !window.confirm('¿Cambiar de fecha y descartar los cambios pendientes?')) {
    dateInput.value = currentDate;
    return;
  }
  setBusy(true);
  say('Cargando planilla…');
  try {
    const sheet = await api(`/api/planillas/${date}`);
    draw(sheet);
    currentDate = sheet.fecha;
    dateInput.value = currentDate;
    table.scrollTo(0, 0);
    dirty = false;
    say(sheet.productos.length ? '' : 'El catálogo todavía está vacío.');
  } catch (error) {
    dateInput.value = currentDate || date;
    say(error.message === 'Failed to fetch' ? 'No se pudo conectar con el PC. Vuelve a intentar.' : error.message, true);
  } finally {
    setBusy(false);
  }
}

rows.addEventListener('input', () => {
  dirty = true;
  editStatus(readEdits());
  saveButton.disabled = busy;
});
dateInput.addEventListener('change', () => void openDate(dateInput.value));

saveButton.addEventListener('click', async () => {
  if (busy || !currentDate) return;
  const edits = readEdits();
  if (edits.invalid) {
    editStatus(edits);
    rows.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }
  if (savedCount && !edits.purchases.length
      && !window.confirm('¿Quitar las compras guardadas para esta fecha?')) return;
  setBusy(true);
  say('Guardando planilla…');
  try {
    const saved = await api(`/api/planillas/${currentDate}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ compras: edits.purchases }),
    });
    total.value = formatMoney(saved.granTotal);
    savedCount = saved.compras.length;
    dirty = false;
    if (edits.incomplete) {
      say(savedCount === 1 ? 'Se guardó 1 renglón completo.' : `Se guardaron ${savedCount} renglones completos.`);
    } else {
      say('Planilla guardada.');
    }
  } catch (error) {
    say(`No se pudo guardar. ${error.message}`, true);
  } finally {
    setBusy(false);
  }
});

for (let index = 0; index < 12; index++) {
  historyMonth.add(new Option(monthFormat.format(new Date(2026, index, 1)), String(index + 1)));
}

async function showHistory() {
  historyRequest?.abort();
  const request = new AbortController();
  historyRequest = request;
  historyDays.replaceChildren();
  if (!historyYear.value || !historyYear.validity.valid) {
    historyStatus.textContent = 'Elige un año válido.';
    return;
  }
  historyStatus.textContent = 'Cargando historial…';
  const year = historyYear.value.padStart(4, '0');
  try {
    const history = await api(`/api/historial?anio=${year}&mes=${historyMonth.value}`, { signal: request.signal });
    historyStatus.textContent = history.fechas.length ? '' : 'Aún no hay planillas guardadas en este mes.';
    for (const date of history.fechas) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = dayFormat.format(new Date(`${date}T12:00:00`));
      button.addEventListener('click', () => {
        historyDialog.close();
        void openDate(date);
      });
      item.append(button);
      historyDays.append(item);
    }
  } catch (error) {
    if (error.name !== 'AbortError') historyStatus.textContent = error.message;
  }
}

historyButton.addEventListener('click', () => {
  const [year, month] = (currentDate || localDate()).split('-');
  historyYear.value = Number(year);
  historyMonth.value = Number(month);
  historyDialog.showModal();
  void showHistory();
});
historyYear.addEventListener('change', showHistory);
historyMonth.addEventListener('change', showHistory);
historyDialog.addEventListener('close', () => historyRequest?.abort());

const viewport = window.visualViewport;
viewport?.addEventListener('resize', () => {
  const editing = rows.contains(document.activeElement);
  layout.toggleAttribute('data-editing', viewport.scale === 1 && editing && viewport.height < 500);
  if (viewport.scale === 1 && editing) {
    document.documentElement.style.setProperty('--visible-height', `${viewport.height}px`);
    requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  } else {
    document.documentElement.style.removeProperty('--visible-height');
  }
});
rows.addEventListener('focusout', () => {
  requestAnimationFrame(() => {
    if (!rows.contains(document.activeElement)) {
      document.documentElement.style.removeProperty('--visible-height');
      layout.removeAttribute('data-editing');
    }
  });
});

dateInput.value = localDate();
void openDate(dateInput.value);
