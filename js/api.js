async function callApi(action, payload) {
  const session = getSession();
  const body = {
    action: action,
    payload: Object.assign({}, payload, { token: session ? session.token : null })
  };
  const start = performance.now();
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });
  } catch (err) {
    console.log('[callApi]', action, Math.round(performance.now() - start) + 'ms', 'FETCH_ERROR');
    return { ok: false, error: '서버와 통신할 수 없습니다. 네트워크를 확인해주세요. (' + err.message + ')' };
  }

  const text = await res.text();
  console.log('[callApi]', action, Math.round(performance.now() - start) + 'ms');
  try {
    return JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      error: '서버 응답을 해석할 수 없습니다. (HTTP ' + res.status + ') ' + text.slice(0, 200)
    };
  }
}

// ---------- 접수증 사진 → 구글 드라이브 (직원 본인 계정으로 업로드) ----------
let driveToken_ = { value: '', exp: 0 };

// 드라이브 권한 토큰 (1시간). 없으면 확인창을 띄움: 팝업은 클릭 직후에만 열리므로 확인 버튼 클릭에 붙여서 요청
async function getDriveToken_() {
  if (driveToken_.exp > Date.now() + 60000) return driveToken_.value;
  if (!(await showConfirm('접수증 사진을 다루려면 구글 드라이브 연결이 필요해요. 연결할까요?'))) {
    throw new Error('드라이브 연결을 취소했습니다.');
  }
  return new Promise((resolve, reject) => {
    const session = getSession();
    google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: 'https://www.googleapis.com/auth/drive',
      hint: session ? session.email : undefined,
      callback: (res) => {
        if (!res.access_token) return reject(new Error(res.error_description || res.error || '드라이브 연결 실패'));
        driveToken_ = { value: res.access_token, exp: Date.now() + res.expires_in * 1000 };
        resolve(res.access_token);
      },
      error_callback: (err) => reject(new Error('드라이브 연결 실패 (' + (err.type || err.message) + ')'))
    }).requestAccessToken();
  });
}

// 사진을 긴 변 2000px JPEG로 줄여서 접수증 폴더에 올리고, 링크를 접수건에 저장
async function uploadReceiptPhoto(item, file) {
  try {
    const token = await getDriveToken_();
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));

    // 파일 이름: 촬영일_회원카드_브랜드_품목_바코드.jpg (드라이브에서 찾기 쉽게)
    // 촬영일은 사진 파일의 날짜(휴대폰 사진은 찍은 날)
    const shotDate = new Date(file.lastModified || Date.now()).toLocaleDateString('sv-SE').replace(/-/g, '');
    const name = [shotDate, item.회원카드, item.브랜드, item.품목, item.바코드번호]
      .map((part) => String(part || '').trim()).filter(Boolean)
      .join('_').replace(/[\\/:*?"<>|]/g, '') + '.jpg';
    const body = new FormData();
    body.append('metadata', new Blob([JSON.stringify({ name: name, parents: [RECEIPT_FOLDER_ID] })], { type: 'application/json' }));
    body.append('file', jpeg);
    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=webViewLink', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: body
    });
    const uploaded = await res.json();
    if (!uploaded.webViewLink) {
      if (res.status === 401) driveToken_.exp = 0; // 토큰이 만료됐으면 다음에 다시 연결
      return { ok: false, error: '드라이브 업로드 실패: ' + ((uploaded.error && uploaded.error.message) || res.status) };
    }
    const saved = await callApi('updateAS', { id: item.id, form: { 접수증링크: uploaded.webViewLink } });
    return saved.ok ? { ok: true, link: uploaded.webViewLink } : saved;
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// 접수증 사진 삭제: 드라이브 사진은 휴지통으로(30일 안에 되살릴 수 있음), 접수건의 링크는 비움
async function deleteReceiptPhoto(item) {
  try {
    const fileId = (String(item.접수증링크 || '').match(/\/d\/([^/?]+)/) || [])[1];
    let note = '';
    if (fileId) {
      const token = await getDriveToken_();
      const res = await fetch('https://www.googleapis.com/drive/v3/files/' + fileId + '?supportsAllDrives=true', {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true })
      });
      if (res.status === 401) {
        driveToken_.exp = 0;
        return { ok: false, error: '드라이브 연결이 만료되었습니다. 다시 눌러주세요.' };
      }
      // 이미 지워졌으면(404) 그냥 링크만 지움. 남의 사진이라 못 지우면(403) 링크만 지우고 알려줌
      if (!res.ok && res.status !== 404) note = '드라이브 사진은 올린 사람만 지울 수 있어서, 사이트의 링크만 지웠습니다.';
    }
    const saved = await callApi('updateAS', { id: item.id, form: { 접수증링크: '' } });
    return saved.ok ? { ok: true, note: note } : saved;
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
