const LIST_FILTERS = {
  '전체': null,
  '접수 필요': (r) => r.상태 === '접수 필요',
  '회수 필요': (r) => r.상태 === '회수 필요',
  '중동사 진행': (r) => r.매장위치 === '중동사',
  '아토즈레더 진행': (r) => r.매장위치 === '아토즈레더',
  '택배 접수': (r) => String(r.매장위치 || '').indexOf('택배') !== -1
};

const LIST_COLUMNS = [
  { label: '순번', sortable: false },
  { label: '고객분류', field: '고객분류', sortable: true },
  { label: '휴대폰번호', field: '회원연락처', sortable: true },
  { label: '회원카드', field: '회원카드', sortable: true },
  { label: '바코드번호', field: '바코드번호', sortable: true },
  { label: '브랜드', field: '브랜드', sortable: true },
  { label: '품목', field: '품목', sortable: true },
  { label: '접수일', field: '접수일시', sortable: true },
  { label: '접수자', field: '접수자', sortable: true },
  { label: '상태', field: '상태', sortable: true },
  { label: '', sortable: false }
];

const LIST_EDIT_FIELDS = [
  ['고객분류', 'text'], ['회원카드', 'text'], ['회원연락처', 'text'],
  ['수거요청일자', 'date'], ['바코드번호', 'text'],
  ['브랜드', 'text'], ['품목', 'text'], ['품번', 'text'], ['생산연도', 'text'],
  ['사이즈', 'text'], ['색상', 'text'], ['매장위치', 'text'],
  ['브랜드AS동의일', 'date'], ['손상부위', 'text'], ['요청건관련메모', 'text'],
  ['수선비', 'number']
];

// '롯데 2층' → ['롯데', '2층'] (층이 없으면 '-')
function splitStoreFloor_(location) {
  const text = String(location || '').trim();
  const m = text.match(/^(.*?)\s*(B?\d+\s*(?:층|F))$/i);
  return m ? [m[1] || '-', m[2]] : [text || '-', '-'];
}

function loadExcelJs_() {
  if (window.ExcelJS) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('엑셀 기능을 불러오지 못했습니다. 네트워크를 확인해주세요.'));
    document.head.appendChild(script);
  });
}

// 브랜드 AS 접수 내역 엑셀 (기존 수작업 양식과 같은 모양)
// 시트 1 '요약': 백화점 → 브랜드 → 층수별 개수, 시트 2 '상세': 한 건씩
async function downloadAsExcel_(items) {
  if (!items.length) return showAlert('내려받을 항목이 없습니다.');
  try { await loadExcelJs_(); } catch (err) { return showAlert(err.message); }

  const rows = items.map((r) => {
    const [store, floor] = splitStoreFloor_(r.매장위치);
    return [r.회원카드 || '', r.브랜드 || '', r.바코드번호 || '', r.품목 || '', store, floor, r.손상부위 || '', r.요청건관련메모 || '', r.접수증링크 || ''];
  });

  const font = { name: '맑은 고딕', size: 11, color: { argb: 'FF000000' } };
  const bold = { ...font, bold: true };
  const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const blueLine = { style: 'thin', color: { argb: 'FF83CCEB' } };
  // 표가 B열부터 시작 (A열은 좁은 여백)
  const fillFromB = (row, values) => values.forEach((v, i) => { row.getCell(2 + i).value = v; });
  const book = new ExcelJS.Workbook();

  // 요약: 피벗표처럼 B3부터, 눈금선 없음, 머리·합계 줄 하늘색
  const summary = book.addWorksheet('요약', { views: [{ showGridLines: false }] });
  summary.columns = [{ width: 2.2 }, { width: 35 }, { width: 33 }, { width: 8.2 }, { width: 13 }];
  const counts = new Map();
  rows.forEach((r) => {
    const key = JSON.stringify([r[4], r[1], r[5]]);
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  // 엑셀 피벗과 같은 순서: 영문·숫자 먼저, 그다음 한글
  const byText = (a, b) => a.localeCompare(b, 'en');
  const keys = [...counts.keys()].map((k) => JSON.parse(k)).sort((a, b) => byText(a[0], b[0]) || byText(a[1], b[1]));
  let rowNo = 3;
  const head = summary.getRow(rowNo++);
  fillFromB(head, ['백화점', '브랜드', '층수', '개수 : 바코드']);
  keys.forEach((k, i) => {
    const newStore = i === 0 || keys[i - 1][0] !== k[0];
    const row = summary.getRow(rowNo++);
    fillFromB(row, [newStore ? k[0] : '', k[1], k[2], counts.get(JSON.stringify(k))]);
    row.font = font;
    row.getCell(2).font = bold;
    row.getCell(3).font = bold;
    if (newStore) [2, 3, 4, 5].forEach((c) => { row.getCell(c).border = { top: blueLine }; });
  });
  const total = summary.getRow(rowNo);
  fillFromB(total, ['총합계', '', '', rows.length]);
  [head, total].forEach((row) => {
    [2, 3, 4, 5].forEach((c) => {
      const cell = row.getCell(c);
      cell.font = bold;
      cell.fill = solid('FFC0E6F5');
      cell.border = row === head ? { bottom: blueLine } : { top: { style: 'double', color: { argb: 'FF83CCEB' } } };
    });
  });

  // 상세: B2부터, 머리줄 회색·굵게·가운데, 필터
  const detail = book.addWorksheet('상세');
  detail.columns = [1.9, 16.6, 28.3, 30.1, 13.7, 31.3, 6, 59.8, 54.1, 12].map((width) => ({ width }));
  const detailHead = detail.getRow(2);
  fillFromB(detailHead, ['회원카드', '브랜드', '바코드', '품목', '백화점', '층수', '손상 부위', '특이사항', '접수증']);
  for (let c = 2; c <= 10; c++) {
    const cell = detailHead.getCell(c);
    cell.font = bold;
    cell.fill = solid('FFD9D9D9');
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  }
  // 특이사항 있는 건은 아래로 모아 노란색, 그중 '불가'가 들어간 건은 분홍색 (기존 양식과 같게)
  const detailRows = rows.filter((r) => !r[7]).concat(rows.filter((r) => r[7]));
  detailRows.forEach((values, i) => {
    const row = detail.getRow(3 + i);
    fillFromB(row, values.slice(0, 8));
    row.font = font;
    if (values[8]) {
      row.getCell(10).value = { text: '사진 보기', hyperlink: values[8] };
      row.getCell(10).font = { ...font, color: { argb: 'FF0563C1' }, underline: true };
    }
    row.alignment = { vertical: 'middle' };
    row.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
    if (values[7]) {
      const fill = solid(values[7].includes('불가') ? 'FFFBE2D5' : 'FFFFFF00');
      for (let c = 2; c <= 10; c++) row.getCell(c).fill = fill;
    }
  });
  detail.autoFilter = { from: 'B2', to: 'J2' };

  const buffer = await book.xlsx.writeBuffer();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  link.download = new Date().toLocaleDateString('sv-SE').replace(/-/g, '') + '_브랜드 AS 접수 내역.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// 접수증 사진이 등록된 건 표시 (목록 표·카드)
function receiptBadge(item) {
  return item.접수증링크 ? '<span class="receipt-badge" title="접수증 사진 등록됨">접수증</span>' : '';
}

function ensureStatusPortal_() {
  let portal = document.getElementById('status-dropdown-portal');
  if (!portal) {
    portal = document.createElement('div');
    portal.id = 'status-dropdown-portal';
    portal.className = 'status-dropdown';
    portal.hidden = true;
    document.body.appendChild(portal);
  }
  return portal;
}

function closeStatusPortal_() {
  const portal = document.getElementById('status-dropdown-portal');
  if (portal) portal.hidden = true;
}

async function renderListTab(container, params) {
  const cachedHtml = sessionStorage.getItem('tabHtml_list');
  container.innerHTML = cachedHtml || loadingScreen('접수 목록을 불러오고 있어요');

  const [listResult, statusOptions] = await Promise.all([
    callApi('listAS', {}),
    getStatusOptions()
  ]);

  if (activeTab !== 'list') return;
  if (!listResult.ok) {
    container.innerHTML = `<div>목록을 불러오지 못했습니다: ${escapeHtml(listResult.error)}</div>`;
    return;
  }
  let currentFilter = '전체';
  let searchText = '';
  let sortField = '접수일시'; // 기본: 최근 접수가 맨 위
  let sortDirection = 'desc';
  let selectedIds = new Set();
  let openMonths = null; // 펼쳐진 달 (처음엔 이번 달만, 없으면 가장 최근 달)
  let shellReady = false; // 검색창을 포함한 뼈대를 만들었는지
  let filteredItems = []; // 지금 필터·검색에 걸린 전체 (접힌 달 포함) — 엑셀 다운로드용

  let specialFilter = null;
  let specialLabel = '';
  if (params && params.agingBucket) {
    specialLabel = `경과기간: ${params.agingBucket}`;
    specialFilter = (r) =>
      r.상태 !== '출고 완료' && r.상태 !== '보상 종결' &&
      computeAgingBucketClient(r.수거요청일자) === params.agingBucket;
  } else if (params && params.staff) {
    specialLabel = `담당자: ${params.staff}`;
    specialFilter = (r) =>
      r.상태 !== '출고 완료' && r.상태 !== '보상 종결' && r.접수자 === params.staff;
  }

  function draw() {
    const filterFn = LIST_FILTERS[currentFilter];
    let items = filterFn ? listResult.items.filter(filterFn) : listResult.items;
    if (specialFilter) items = items.filter(specialFilter);
    if (searchText) {
      const q = searchText.toLowerCase();
      const fields = ['회원카드', '회원연락처', '바코드번호', '품번', '브랜드'];
      items = items.filter((r) => fields.some((f) => String(r[f] || '').toLowerCase().includes(q)));
    }
    filteredItems = items;

    // 열 머리를 누르면 그 열 기준으로 정렬 (달 묶음 안에서)
    items = items.slice().sort((a, b) => {
      const cmp = String(a[sortField] || '').localeCompare(String(b[sortField] || ''), 'ko');
      return sortDirection === 'asc' ? cmp : -cmp;
    });

    // 접수한 달로 묶기 (표에 보이는 접수일과 같은 기준)
    const groups = {};
    items.forEach((item) => {
      const month = String(item.접수일시 || '').slice(0, 7) || '날짜없음';
      (groups[month] = groups[month] || []).push(item);
    });
    const monthKeys = Object.keys(groups).sort((a, b) => b.localeCompare(a));
    if (!openMonths && monthKeys.length) {
      const currentMonth = new Date().toLocaleDateString('sv-SE').slice(0, 7);
      openMonths = new Set([monthKeys.includes(currentMonth) ? currentMonth : monthKeys[0]]);
    }
    const isOpen = (month) => searchText || openMonths.has(month); // 검색 중엔 전체 펼침
    const visibleItems = monthKeys.filter(isOpen).flatMap((month) => groups[month]);

    const filterButtons = Object.keys(LIST_FILTERS).map((name) =>
      `<button data-filter="${escapeHtml(name)}" class="list-tab ${name === currentFilter ? 'active' : ''}">${escapeHtml(name)}</button>`
    ).join('');

    const specialBanner = specialFilter ? `
      <div class="special-filter-banner">
        ${escapeHtml(specialLabel)}
        <button type="button" id="clear-special-filter">필터 해제</button>
      </div>
    ` : '';

    const rowNumber = new Map(items.map((item, i) => [item.id, i + 1]));
    const rows = monthKeys.map((month) => {
      const label = month === '날짜없음' ? '날짜 없음' : month.replace('-', '년 ') + '월';
      const header = `
        <tr class="month-row" data-month="${escapeHtml(month)}">
          <td colspan="${LIST_COLUMNS.length + 1}" data-label="">${isOpen(month) ? '▼' : '▶'} ${escapeHtml(label)} <span>(${groups[month].length}건)</span></td>
        </tr>`;
      return header + (isOpen(month) ? groups[month].map(renderRow).join('') : '');
    }).join('');

    // 휴대폰용: 표 대신 1건 = 3줄 카드 (CSS가 폭에 따라 표/카드 중 하나만 보여줌)
    const cards = monthKeys.map((month) => {
      const label = month === '날짜없음' ? '날짜 없음' : month.replace('-', '년 ') + '월';
      const header = `<div class="month-row list-month" data-month="${escapeHtml(month)}">${isOpen(month) ? '▼' : '▶'} ${escapeHtml(label)} <span>(${groups[month].length}건)</span></div>`;
      return header + (isOpen(month) ? groups[month].map(renderCard).join('') : '');
    }).join('');

    function renderCard(item) {
      const join = (...values) => values.filter((v) => v).map(escapeHtml).join(' · ');
      return `
      <div class="list-card" data-id="${escapeHtml(item.id)}">
        <input type="checkbox" class="row-select-checkbox" data-id="${escapeHtml(item.id)}" ${selectedIds.has(item.id) ? 'checked' : ''} aria-label="선택">
        <div class="list-card-main">
          <div class="list-card-top">
            <span><strong>${escapeHtml(item.회원카드)}</strong>${receiptBadge(item)}</span>
            <button type="button" class="status-chip-trigger ${statusChipClass(item.상태)}" style="${statusChipStyle(item.상태)}" data-id="${escapeHtml(item.id)}">${escapeHtml(item.상태)}</button>
          </div>
          <div class="list-card-sub">${join(item.브랜드, item.품목, item.바코드번호)}</div>
          <div class="list-card-meta">${join(formatDateOnly(item.접수일시), item.접수자, item.고객분류, item.회원연락처)}</div>
        </div>
      </div>`;
    }

    function renderRow(item) {
      return `
      <tr data-id="${escapeHtml(item.id)}">
        <td data-label=""><input type="checkbox" class="row-select-checkbox" data-id="${escapeHtml(item.id)}" ${selectedIds.has(item.id) ? 'checked' : ''}></td>
        <td data-label="순번">${rowNumber.get(item.id)}</td>
        <td data-label="고객분류">${escapeHtml(item.고객분류)}</td>
        <td data-label="휴대폰번호">${escapeHtml(item.회원연락처)}</td>
        <td data-label="회원카드">${escapeHtml(item.회원카드)}${receiptBadge(item)}</td>
        <td data-label="바코드번호">${escapeHtml(item.바코드번호)}</td>
        <td data-label="브랜드">${escapeHtml(item.브랜드)}</td>
        <td data-label="품목">${escapeHtml(item.품목)}</td>
        <td data-label="접수일">${escapeHtml(formatDateOnly(item.접수일시))}</td>
        <td data-label="접수자">${escapeHtml(item.접수자)}</td>
        <td data-label="상태">
          <button type="button" class="status-chip-trigger ${statusChipClass(item.상태)}" style="${statusChipStyle(item.상태)}" data-id="${escapeHtml(item.id)}">${escapeHtml(item.상태)}</button>
        </td>
        <td data-label=""><button class="delete-as-btn">삭제</button></td>
      </tr>`;
    }

    const headerCells = LIST_COLUMNS.map((col) => {
      if (!col.sortable) return `<th>${escapeHtml(col.label)}</th>`;
      const isActive = sortField === col.field;
      const arrow = isActive ? (sortDirection === 'asc' ? ' ▲' : ' ▼') : '';
      return `<th class="sortable-th ${isActive ? 'sorted' : ''}" data-field="${escapeHtml(col.field)}">${escapeHtml(col.label)}${arrow}</th>`;
    }).join('');

    const bulkBar = selectedIds.size > 0 ? `
      <div class="bulk-action-bar">
        <span>${selectedIds.size}건 선택됨</span>
        <select id="bulk-status-select">
          <option value="">상태 일괄 변경...</option>
          ${statusOptions.map((s) => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('')}
        </select>
        <button type="button" class="btn-outline-block" id="bulk-delete-btn">선택 삭제</button>
        <button type="button" class="btn-outline-block" id="bulk-clear-btn">선택 해제</button>
      </div>
    ` : '';

    // 검색창은 처음 한 번만 만들고 그 위·아래만 다시 그림.
    // 매번 검색창까지 새로 만들면 한글 조합이 끊겨 'ㄷㅣㅅ'처럼 자모가 분리됨.
    if (!shellReady) {
      container.innerHTML = `
        <div id="list-top"></div>
        <input type="search" id="list-search" placeholder="회원카드, 연락처, 바코드, 품번, 브랜드로 검색">
        <div id="list-body"></div>
      `;
      container.querySelector('#list-search').addEventListener('input', (e) => {
        searchText = e.target.value;
        draw();
      });
      shellReady = true;
    }
    container.querySelector('#list-top').innerHTML = `
      <div id="list-tab-bar">${filterButtons}<button type="button" class="list-tab" id="excel-download-btn" style="margin-left:auto">엑셀 다운로드 (${selectedIds.size || items.length}건)</button></div>
      ${specialBanner}
    `;
    container.querySelector('#list-body').innerHTML = `
      ${bulkBar}
      <div class="table-scroll">
        <table class="list-table">
          <thead>
            <tr><th><input type="checkbox" id="select-all-checkbox"></th>${headerCells}</tr>
          </thead>
          <tbody>
            ${rows || `<tr><td colspan="${LIST_COLUMNS.length + 1}">표시할 항목이 없습니다.</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="list-cards">${cards || '<div class="field-empty">표시할 항목이 없습니다.</div>'}</div>
    `;

    container.querySelectorAll('.sortable-th').forEach((th) => {
      th.addEventListener('click', () => {
        const field = th.dataset.field;
        if (sortField === field) {
          sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
        } else {
          sortField = field;
          sortDirection = 'asc';
        }
        draw();
      });
    });

    const clearBtn = document.getElementById('clear-special-filter');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        specialFilter = null;
        specialLabel = '';
        draw();
      });
    }

    container.querySelector('#excel-download-btn').addEventListener('click', () => {
      // 선택한 건이 있으면 그것만, 없으면 지금 목록에 걸린 전체
      const picked = selectedIds.size ? listResult.items.filter((r) => selectedIds.has(r.id)) : filteredItems;
      downloadAsExcel_(picked);
    });

    container.querySelectorAll('#list-tab-bar button[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentFilter = btn.dataset.filter;
        draw();
      });
    });

    container.querySelectorAll('.status-chip-trigger').forEach((trigger) => {
      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        openStatusPortal(trigger);
      });
    });

    container.querySelectorAll('.delete-as-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const row = btn.closest('tr');
        const id = row.dataset.id;
        if (!(await showConfirm('이 접수 건을 삭제할까요?'))) return;
        const result = await callApi('deleteAS', { id: id });
        if (result.ok) {
          listResult.items = listResult.items.filter((item) => item.id !== id);
          draw();
        } else {
          await showAlert('삭제 실패: ' + result.error);
        }
      });
    });

    container.querySelectorAll('.list-table tbody tr[data-id], .list-card').forEach((row) => {
      row.addEventListener('click', () => openListDetailModal(row.dataset.id));
    });

    container.querySelectorAll('.month-row').forEach((row) => {
      row.addEventListener('click', () => {
        if (searchText) return; // 검색 중엔 전체 펼침 고정
        const month = row.dataset.month;
        if (openMonths.has(month)) openMonths.delete(month);
        else openMonths.add(month);
        draw();
      });
    });

    // 전체 선택은 펼쳐진(보이는) 건만
    const selectAllCheckbox = document.getElementById('select-all-checkbox');
    selectAllCheckbox.checked = visibleItems.length > 0 && visibleItems.every((item) => selectedIds.has(item.id));
    selectAllCheckbox.addEventListener('click', (e) => e.stopPropagation());
    selectAllCheckbox.addEventListener('change', () => {
      visibleItems.forEach((item) => {
        if (selectAllCheckbox.checked) selectedIds.add(item.id);
        else selectedIds.delete(item.id);
      });
      draw();
    });

    container.querySelectorAll('.row-select-checkbox').forEach((checkbox) => {
      checkbox.addEventListener('click', (e) => e.stopPropagation());
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selectedIds.add(checkbox.dataset.id);
        else selectedIds.delete(checkbox.dataset.id);
        draw();
      });
    });

    const bulkStatusSelect = document.getElementById('bulk-status-select');
    if (bulkStatusSelect) {
      bulkStatusSelect.addEventListener('change', async () => {
        const newStatus = bulkStatusSelect.value;
        if (!newStatus) return;
        if (!(await showConfirm(`선택한 ${selectedIds.size}건의 상태를 "${newStatus}"로 변경할까요?`))) {
          bulkStatusSelect.value = '';
          return;
        }
        const ids = Array.from(selectedIds);
        const results = await Promise.all(ids.map((id) => callApi('updateStatus', { id: id, status: newStatus })));
        ids.forEach((id, i) => {
          if (results[i].ok) {
            const item = listResult.items.find((r) => r.id === id);
            if (item) item.상태 = newStatus;
          }
        });
        selectedIds.clear();
        const failCount = results.filter((r) => !r.ok).length;
        if (failCount > 0) await showAlert(`${failCount}건 변경에 실패했습니다.`);
        draw();
      });
    }

    const bulkClearBtn = document.getElementById('bulk-clear-btn');
    if (bulkClearBtn) {
      bulkClearBtn.addEventListener('click', () => {
        selectedIds.clear();
        draw();
      });
    }

    const bulkDeleteBtn = document.getElementById('bulk-delete-btn');
    if (bulkDeleteBtn) {
      bulkDeleteBtn.addEventListener('click', async () => {
        if (!(await showConfirm(`선택한 ${selectedIds.size}건을 삭제할까요?`))) return;
        const ids = Array.from(selectedIds);
        const results = await Promise.all(ids.map((id) => callApi('deleteAS', { id: id })));
        const failedIds = new Set();
        ids.forEach((id, i) => {
          if (results[i].ok) {
            listResult.items = listResult.items.filter((item) => item.id !== id);
          } else {
            failedIds.add(id);
          }
        });
        selectedIds = failedIds;
        if (failedIds.size > 0) await showAlert(`${failedIds.size}건 삭제에 실패했습니다.`);
        draw();
      });
    }

    sessionStorage.setItem('tabHtml_list', container.innerHTML);
  }

  function openStatusPortal(trigger) {
    const id = trigger.dataset.id;
    const item = listResult.items.find((i) => i.id === id);
    if (!item) return;

    const portal = ensureStatusPortal_();
    const alreadyOpenForThis = !portal.hidden && portal.dataset.forId === id;
    if (alreadyOpenForThis) {
      portal.hidden = true;
      return;
    }

    portal.dataset.forId = id;
    portal.innerHTML = statusOptions.map((s) =>
      `<div class="status-option ${s.name === item.상태 ? 'current' : ''}" data-value="${escapeHtml(s.name)}">
        ${s.color ? `<span class="status-option-dot" style="background:${s.color}"></span>` : ''}${escapeHtml(s.name)}
      </div>`
    ).join('');

    const rect = trigger.getBoundingClientRect();
    portal.style.top = `${rect.bottom + window.scrollY + 6}px`;
    portal.style.left = `${rect.left + window.scrollX}px`;
    portal.style.maxWidth = `${document.documentElement.clientWidth - 16}px`;
    portal.hidden = false;

    const viewportRight = window.scrollX + document.documentElement.clientWidth - 8;
    const portalRight = rect.left + window.scrollX + portal.offsetWidth;
    if (portalRight > viewportRight) {
      const adjustedLeft = Math.max(window.scrollX + 8, viewportRight - portal.offsetWidth);
      portal.style.left = `${adjustedLeft}px`;
    }

    portal.querySelectorAll('.status-option').forEach((option) => {
      option.addEventListener('click', async (e) => {
        e.stopPropagation();
        const newStatus = option.dataset.value;
        const result = await callApi('updateStatus', { id: id, status: newStatus });
        portal.hidden = true;
        if (!result.ok) {
          await showAlert('상태 변경 실패: ' + result.error);
          return;
        }
        item.상태 = newStatus;
        // 표와 휴대폰 카드 양쪽에 같은 칩이 있음
        container.querySelectorAll(`.status-chip-trigger[data-id="${id}"]`).forEach((rowTrigger) => {
          rowTrigger.className = 'status-chip-trigger ' + statusChipClass(newStatus);
          rowTrigger.style.cssText = statusChipStyle(newStatus);
          rowTrigger.textContent = newStatus;
        });
      });
    });
  }

  function renderDetailBody(item) {
    return `
      ${item.접수증링크 ? `<a class="receipt-badge receipt-badge-lg" href="${escapeHtml(item.접수증링크)}" target="_blank" rel="noopener noreferrer">접수증 등록됨 · 사진 보기</a>` : ''}
      <div class="detail-grid">
        ${detailRow('브랜드', escapeHtml(item.브랜드))}
        ${detailRow('품목', escapeHtml(item.품목))}
        ${detailRow('품번', escapeHtml(item.품번))}
        ${detailRow('생산연도', escapeHtml(item.생산연도))}
        ${detailRow('사이즈', escapeHtml(item.사이즈))}
        ${detailRow('색상', escapeHtml(item.색상))}
        ${detailRow('고객분류', escapeHtml(item.고객분류))}
        ${detailRow('회원카드', escapeHtml(item.회원카드))}
        ${detailRow('회원연락처', escapeHtml(item.회원연락처))}
        ${detailRow('바코드번호', escapeHtml(item.바코드번호))}
        ${detailRow('매장위치', escapeHtml(item.매장위치))}
        ${detailRow('수거요청일자', escapeHtml(formatDateOnly(item.수거요청일자)))}
        ${detailRow('브랜드AS동의일', escapeHtml(formatDateOnly(item.브랜드AS동의일)))}
        ${detailRow('접수자', escapeHtml(item.접수자))}
        ${detailRow('접수일시', escapeHtml(formatDateOnly(item.접수일시)))}
        ${detailRow('현재상태', statusBadge(item.상태))}
        ${detailRow('수선비', escapeHtml(formatWon(item.수선비) || '(미입력)'))}
      </div>
      ${detailRow('손상부위', escapeHtml(item.손상부위))}
      ${detailRow('요청건관련메모', escapeHtml(item.요청건관련메모))}
      ${detailRow('현장메모', escapeHtml(item.현장메모 || '(없음)'))}
      ${detailRow('접수증', `${item.접수증링크 ? `<a href="${escapeHtml(item.접수증링크)}" target="_blank" rel="noopener noreferrer">사진 보기</a> · ` : ''}<label class="receipt-upload-label">${item.접수증링크 ? '다시 올리기' : '사진 올리기'}<input type="file" id="receipt-file-input" accept="image/*" hidden></label>${item.접수증링크 ? ' · <button type="button" class="receipt-upload-label" id="receipt-delete-btn">삭제</button>' : ''}`)}
      ${detailRow('상태 변경 이력', '<div id="status-history-body">불러오는 중...</div>')}
      <button type="button" class="btn-outline-block" id="list-edit-btn">수정</button>
    `;
  }

  async function loadStatusHistory_(id) {
    const result = await callApi('listStatusHistory', { id: id });
    const el = document.getElementById('status-history-body');
    if (!el) return;
    if (!result.ok || !result.items.length) {
      el.textContent = '이력이 없습니다.';
      return;
    }
    el.innerHTML = result.items.map((h) => `
      <div class="history-row">${escapeHtml(String(h.변경일시 || '').replace('T', ' ').slice(0, 16))} · ${escapeHtml(h.변경자)}: ${escapeHtml(h.이전상태 || '(없음)')} → ${escapeHtml(h.새상태)}</div>
    `).join('');
  }

  function renderEditBody(item) {
    const fieldsHtml = LIST_EDIT_FIELDS.map(([name, type]) => `
      <label>${name}<input type="${type}" name="${name}" value="${escapeHtml(item[name] ?? '')}" ${type === 'number' ? 'min="0" step="1" inputmode="numeric"' : ''}></label>
    `).join('');
    return `
      <form id="list-edit-form">
        <div class="detail-grid">${fieldsHtml}</div>
        <div class="wizard-actions" style="margin-top: 16px;">
          <button type="submit" class="btn-primary-block">저장</button>
          <button type="button" class="btn-outline-block" id="list-edit-cancel">취소</button>
        </div>
      </form>
    `;
  }

  function openListDetailModal(id) {
    const item = listResult.items.find((i) => i.id === id);
    if (!item) return;

    const modal = openDetailModal(`${item.바코드번호} 접수 상세`, renderDetailBody(item));
    wireView();

    function showView() {
      modal.querySelector('.modal-body').innerHTML = renderDetailBody(item);
      wireView();
    }

    function wireView() {
      modal.querySelector('#list-edit-btn').addEventListener('click', showEdit);
      loadStatusHistory_(id);
      modal.querySelector('#receipt-file-input').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        e.target.closest('label').textContent = '올리는 중...';
        const result = await uploadReceiptPhoto(item, file);
        if (result.ok) item.접수증링크 = result.link;
        else await showAlert('접수증 업로드 실패: ' + result.error);
        showView();
        draw();
      });
      const deleteBtn = modal.querySelector('#receipt-delete-btn');
      if (deleteBtn) deleteBtn.addEventListener('click', async () => {
        if (!(await showConfirm('접수증 사진을 삭제할까요? 드라이브 사진은 휴지통으로 옮겨져요.'))) return;
        deleteBtn.textContent = '삭제 중...';
        const result = await deleteReceiptPhoto(item);
        if (result.ok) {
          item.접수증링크 = '';
          if (result.note) await showAlert(result.note);
        } else {
          await showAlert('접수증 삭제 실패: ' + result.error);
        }
        showView();
        draw();
      });
    }

    function showEdit() {
      modal.querySelector('.modal-body').innerHTML = renderEditBody(item);
      modal.querySelector('#list-edit-cancel').addEventListener('click', showView);
      modal.querySelector('#list-edit-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const formData = new FormData(e.target);
        const form = {};
        formData.forEach((value, key) => { form[key] = value; });

        const result = await callApi('updateAS', { id: item.id, form: form });
        if (!result.ok) {
          await showAlert('수정 실패: ' + result.error);
          return;
        }
        Object.assign(item, form);
        await showAlert('수정되었습니다.');
        closeAppModal();
        draw();
      });
    }

  }

  draw();

  document.addEventListener('click', (e) => {
    const portal = document.getElementById('status-dropdown-portal');
    if (portal && !portal.hidden && !portal.contains(e.target) && !e.target.classList.contains('status-chip-trigger')) {
      portal.hidden = true;
    }
  });
}
