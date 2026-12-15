// 选项页面脚本
document.addEventListener('DOMContentLoaded', () => {
  loadSites();
  refreshStorageStatus();
  
  document.getElementById('site-form').addEventListener('submit', addSite);
  document.getElementById('import-file').addEventListener('change', handleImport);
  
  // 添加其他按钮事件监听
  document.getElementById('test-secret-btn').addEventListener('click', testSecret);
  document.getElementById('export-btn').addEventListener('click', exportData);
  document.getElementById('export-encrypted-btn').addEventListener('click', exportEncrypted);
  document.getElementById('import-btn').addEventListener('click', importData);
  document.getElementById('import-qr-btn').addEventListener('click', importQRCodes);
  document.getElementById('import-qr-files').addEventListener('change', handleQRImport);
  document.getElementById('import-google-btn').addEventListener('click', importGoogleAuth);
  document.getElementById('import-google-qr').addEventListener('change', handleGoogleQRImport);
  document.getElementById('select-all').addEventListener('change', toggleSelectAll);
  document.getElementById('delete-selected-btn').addEventListener('click', deleteSelected);
  document.getElementById('restore-backup-btn').addEventListener('click', restoreBackup);
  document.getElementById('clear-sync-btn').addEventListener('click', clearSyncSites);
  
  // 为站点操作按钮添加事件委托
  document.addEventListener('click', (e) => {
    if (e.target.classList.contains('edit-btn')) {
      const siteName = e.target.dataset.site;
      editSite(siteName);
    } else if (e.target.classList.contains('delete-btn')) {
      const siteName = e.target.dataset.site;
      deleteSite(siteName);
    } else if (e.target.classList.contains('save-edit-btn')) {
      const originalName = e.target.dataset.original;
      saveEdit(originalName);
    } else if (e.target.classList.contains('cancel-edit-btn')) {
      const originalName = e.target.dataset.original;
      cancelEdit(originalName);
    }
  });
});

function parseDomains(text) {
  const raw = text
    ? text.replace(/，/g, ',').split(/[,\n]/).map(d => d.trim()).filter(Boolean)
    : [];
  const valid = [];
  const invalid = [];
  for (const entry of raw) {
    const normalized = normalizeHost(entry);
    if (isValidDomainPattern(normalized)) {
      if (!valid.includes(normalized)) valid.push(normalized);
    } else {
      if (!invalid.includes(entry)) invalid.push(entry);
    }
  }
  return { valid, invalid };
}

async function refreshStorageStatus() {
  const statusEl = document.getElementById('storage-status');
  if (!statusEl) return;
  try {
    const status = await totpGetStorageStatus();
    const parts = [];
    parts.push(`本机站点 ${status.siteCount} 个`);
    parts.push(status.migrated ? '本地已迁移' : '尚未迁移');
    if (status.hasBackup) {
      parts.push(`上次备份：${status.backupTime || '未知时间'}（${status.backupCount} 个站点）`);
    } else {
      parts.push('暂无备份');
    }
    if (status.syncSiteCount !== null && status.syncSiteCount > 0) {
      parts.push(`同步存储里还有 ${status.syncSiteCount} 个旧站点（已保留，可手动清空）`);
    }
    statusEl.textContent = parts.join(' · ');
  } catch (e) {
    statusEl.textContent = '读取存储状态失败，请刷新重试（现有数据不会被覆盖）';
  }
}

async function loadSites() {
  let sites;
  try {
    sites = await getSites();
  } catch (e) {
    const container = document.getElementById('sites-container');
    container.replaceChildren();
    const failed = document.createElement('p');
    failed.style.cssText = 'color: #b00020; text-align: center; padding: 20px;';
    failed.textContent = '读取站点配置失败，请刷新重试（不会覆盖已有数据）';
    container.appendChild(failed);
    return;
  }
  const container = document.getElementById('sites-container');
  
  if (Object.keys(sites).length === 0) {
    container.replaceChildren();
    const empty = document.createElement('p');
    empty.style.cssText = 'color: #666; text-align: center; padding: 20px;';
    empty.textContent = '暂无站点配置';
    container.appendChild(empty);
    refreshStorageStatus();
    return;
  }

  container.replaceChildren();
  
  Object.entries(sites).forEach(([siteName, siteData], index) => {
    const siteItem = createSiteItem(siteName, siteData, index);
    container.appendChild(siteItem);
  });
  
  // 添加复选框事件监听
  document.querySelectorAll('.site-checkbox').forEach(checkbox => {
    checkbox.addEventListener('change', updateDeleteButton);
  });
  
  updateDeleteButton();
  refreshStorageStatus();
}

function createSiteItem(siteName, siteData, index) {
  const item = document.createElement('div');
  item.className = 'site-item';

  const domains = siteData.domains ? siteData.domains.join(', ') : '无';

  const left = document.createElement('div');
  left.style.cssText = 'display: flex; align-items: center; margin-right: 16px;';
  const idx = document.createElement('span');
  idx.style.cssText = 'margin-right: 8px; color: #666; font-size: 14px;';
  idx.textContent = (index + 1) + '.';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'site-checkbox';
  cb.dataset.site = siteName;
  cb.style.cssText = 'margin-right: 8px;';
  left.appendChild(idx);
  left.appendChild(cb);

  const info = document.createElement('div');
  info.className = 'site-info';
  info.style.flexGrow = '1';
  const h3 = document.createElement('h3');
  h3.textContent = siteName;
  const pDomains = document.createElement('p');
  pDomains.textContent = '域名: ' + domains;
  const pSecret = document.createElement('p');
  pSecret.textContent = '密钥: ' + String(siteData.secret || '').substring(0, 8) + '...';
  info.appendChild(h3);
  info.appendChild(pDomains);
  info.appendChild(pSecret);

  const actions = document.createElement('div');
  actions.className = 'site-actions';
  const editBtn = document.createElement('button');
  editBtn.className = 'btn-secondary edit-btn';
  editBtn.dataset.site = siteName;
  editBtn.textContent = '编辑';
  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'btn-danger delete-btn';
  deleteBtn.dataset.site = siteName;
  deleteBtn.textContent = '删除';
  actions.appendChild(editBtn);
  actions.appendChild(deleteBtn);

  item.appendChild(left);
  item.appendChild(info);
  item.appendChild(actions);
  return item;
}

function makeFormGroup(labelText, inputId, value, placeholder) {
  const group = document.createElement('div');
  group.style.cssText = 'margin-bottom: 8px;';
  const label = document.createElement('label');
  label.style.cssText = 'display: block; font-size: 12px; color: #555; margin-bottom: 4px; font-weight: bold;';
  label.textContent = labelText;
  const input = document.createElement('input');
  input.type = 'text';
  input.id = inputId;
  input.value = value || '';
  if (placeholder) input.placeholder = placeholder;
  input.style.cssText = 'width: 100%; padding: 8px 12px; border: 1px solid #ccc; border-radius: 4px; font-size: 14px; box-sizing: border-box;';
  group.appendChild(label);
  group.appendChild(input);
  return group;
}

async function addSite(event) {
  event.preventDefault();
  
  const name = document.getElementById('site-name').value.trim();
  const secret = document.getElementById('site-secret').value.trim().toUpperCase();
  const domainsText = document.getElementById('site-domains').value.trim();
  
  if (!name || !secret) {
    alert('请填写站点名称和密钥');
    return;
  }
  
  // 验证密钥格式
  if (!isValidBase32Secret(secret)) {
    alert('密钥格式不正确，请使用Base32格式（A-Z, 2-7）');
    return;
  }
  
  const parsed = parseDomains(domainsText);
  if (parsed.invalid.length > 0) {
    alert('以下域名格式不正确，已忽略：\n' + parsed.invalid.join('\n'));
  }
  const domains = parsed.valid;
  
  try {
    const sites = await getSites();
    sites[name] = {
      secret: secret,
      domains: domains,
      createdAt: new Date().toISOString()
    };
    await saveSites(sites);
  } catch (e) {
    alert('保存失败：无法安全读写本地存储，请刷新后重试');
    return;
  }
  
  // 清空表单
  document.getElementById('site-form').reset();
  
  // 重新加载列表
  await loadSites();
  refreshStorageStatus();
  
  showMessage('站点添加成功！');
}

async function deleteSite(siteName) {
  if (!confirm(`确定要删除站点 "${siteName}" 吗？`)) {
    return;
  }
  
  const sites = await getSites();
  delete sites[siteName];
  await saveSites(sites);
  
  await loadSites();
  showMessage('站点删除成功！');
}

async function editSite(siteName) {
  const sites = await getSites();
  const siteData = sites[siteName];

  if (!siteData) return;

  // 找到对应的站点项
  const siteItems = document.querySelectorAll('.site-item');
  let targetItem = null;

  for (const item of siteItems) {
    const editBtn = item.querySelector('.edit-btn');
    if (editBtn && editBtn.dataset.site === siteName) {
      targetItem = item;
      break;
    }
  }

  if (!targetItem) return;

  // 创建编辑表单（纯 DOM，不拼 HTML 字符串）
  const editForm = document.createElement('div');
  editForm.className = 'site-item';
  editForm.style.background = '#f0f8ff';
  editForm.style.border = '2px solid #007cba';

  const domains = siteData.domains ? siteData.domains.join(', ') : '';

  const left = document.createElement('div');
  left.style.cssText = 'display: flex; align-items: center; margin-right: 16px;';
  const idx = document.createElement('span');
  idx.style.cssText = 'margin-right: 8px; color: #666; font-size: 14px;';
  idx.textContent = (Array.from(document.querySelectorAll('.site-item')).indexOf(targetItem) + 1) + '.';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'site-checkbox';
  cb.style.cssText = 'margin-right: 8px;';
  cb.disabled = true;
  left.appendChild(idx);
  left.appendChild(cb);

  const fields = document.createElement('div');
  fields.style.flexGrow = '1';
  fields.appendChild(makeFormGroup('站点名称', `edit-name-${siteName}`, siteName, ''));
  // 不把已有密钥回填到输入框：留空表示保留原密钥
  fields.appendChild(makeFormGroup('TOTP密钥', `edit-secret-${siteName}`, '', '留空表示不修改'));
  fields.appendChild(makeFormGroup('匹配域名', `edit-domains-${siteName}`, domains,
    '用逗号分隔，例如: github.com, www.github.com'));

  const actions = document.createElement('div');
  actions.className = 'site-actions';
  const saveBtn = document.createElement('button');
  saveBtn.className = 'btn-primary save-edit-btn';
  saveBtn.dataset.original = siteName;
  saveBtn.textContent = '保存';
  saveBtn.style.marginLeft = '8px';
  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'btn-secondary cancel-edit-btn';
  cancelBtn.dataset.original = siteName;
  cancelBtn.textContent = '取消';
  cancelBtn.style.marginLeft = '8px';
  actions.appendChild(saveBtn);
  actions.appendChild(cancelBtn);

  editForm.appendChild(left);
  editForm.appendChild(fields);
  editForm.appendChild(actions);

  // 替换原站点项
  targetItem.style.display = 'none';
  targetItem.parentNode.insertBefore(editForm, targetItem.nextSibling);
}

function testSecret() {
  const secret = document.getElementById('site-secret').value.trim().toUpperCase();
  
  if (!secret) {
    alert('请先输入密钥');
    return;
  }
  
  try {
    const code = TOTP.generateTOTP(secret);
    const remaining = TOTP.getRemainingSeconds();
    alert(`测试成功！\n当前验证码: ${code}\n剩余时间: ${remaining}秒`);
  } catch (error) {
    alert('密钥格式错误或无效: ' + error.message);
  }
}

function downloadJson(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function exportData() {
  const ok = confirm('警告：导出文件是明文凭证包，包含全部 TOTP 密钥。\n任何拿到文件的人都可以生成你的验证码。\n\n确定要导出明文吗？');
  if (!ok) return;
  const sites = await getSites();
  const data = {
    version: '1.0',
    exportTime: new Date().toISOString(),
    sites: sites
  };
  downloadJson(`totp-sites-${new Date().toISOString().split('T')[0]}.json`, data);
}

async function exportEncrypted() {
  const passphrase = prompt('设置用于加密导出文件的口令（至少 8 个字符）：');
  if (!passphrase) return;
  if (passphrase.length < 8) {
    alert('口令至少 8 个字符');
    return;
  }
  const sites = await getSites();
  try {
    const payload = await encryptSites(sites, passphrase);
    downloadJson(`totp-sites-encrypted-${new Date().toISOString().split('T')[0]}.json`, payload);
    showMessage('已导出加密备份；请牢记口令，口令丢失将无法恢复。');
  } catch (error) {
    alert('加密导出失败: ' + error.message);
  }
}

function importData() {
  document.getElementById('import-file').click();
}

async function handleImport(event) {
  const file = event.target.files[0];
  if (!file) return;

  try {
    if (file.size > 1024 * 1024) {
      alert('导入文件过大（上限 1 MB），已拒绝');
      event.target.value = '';
      return;
    }
    const text = await file.text();
    const data = JSON.parse(text);

    let imported = null;
    if (data && data.format === 'totp-encrypted-v1') {
      const passphrase = prompt('请输入导入时设置的口令：');
      if (!passphrase) return;
      try {
        imported = await decryptSites(data, passphrase);
      } catch (e) {
        alert('解密失败：口令错误或文件损坏');
        return;
      }
    } else if (data && data.sites) {
      imported = data.sites;
    } else {
      alert('导入文件格式不正确');
      return;
    }

    const rawCount = (imported && typeof imported === 'object' && !Array.isArray(imported))
      ? Object.keys(imported).length
      : 0;
    imported = normalizeImportedSites(imported);
    if (Object.keys(imported).length === 0) {
      alert('导入文件中没有有效站点');
      return;
    }
    if (Object.keys(imported).length < rawCount) {
      alert(`导入文件中有 ${rawCount - Object.keys(imported).length} 条无效站点（密钥或域名格式不合法），已跳过`);
    }

    const current = await getSites();
    const overwrite = confirm('导入方式：\n点“确定”= 覆盖现有配置（覆盖前自动备份当前配置）\n点“取消”= 合并到现有配置');
    if (overwrite) {
      await totpBackupSites(current);
      await saveSites(imported);
      showMessage('配置已覆盖导入（原配置已备份到扩展本地存储）');
    } else {
      const conflicts = Object.keys(imported).filter(name => Object.prototype.hasOwnProperty.call(current, name));
      if (conflicts.length > 0) {
        const replaceConflicts = confirm(
          `合并导入发现 ${conflicts.length} 个同名站点：\n${conflicts.join('、')}\n\n` +
          '点“确定”= 用导入文件中的密钥覆盖这些同名站点（覆盖前自动备份当前配置）\n' +
          '点“取消”= 保留现有站点，仅追加不重名的站点'
        );
        if (replaceConflicts) {
          await totpBackupSites(current);
          await saveSites(Object.assign({}, current, imported));
          showMessage('配置已合并导入（同名站点已覆盖，原配置已备份）');
        } else {
          await saveSites(Object.assign({}, imported, current));
          showMessage('配置已合并导入（同名站点保留原配置）');
        }
      } else {
        await saveSites(Object.assign({}, current, imported));
        showMessage('配置已合并导入');
      }
    }
    await loadSites();
    refreshStorageStatus();
  } catch (error) {
    alert('导入失败: ' + error.message);
  }

  // 清空文件选择
  event.target.value = '';
}

async function getSites() {
  return await totpGetSites();
}

async function saveSites(sites) {
  return await totpSaveSites(sites);
}

function showMessage(text) {
  const message = document.getElementById('success-message');
  message.textContent = text;
  message.style.display = 'block';
  
  setTimeout(() => {
    message.style.display = 'none';
  }, 3000);
}

function importQRCodes() {
  document.getElementById('import-qr-files').click();
}

async function handleQRImport(event) {
  const files = Array.from(event.target.files);
  if (files.length === 0) return;
  
  let successCount = 0;
  let failCount = 0;
  
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue;
    
    try {
      const secret = await extractSecretFromQR(file);
      if (secret) {
        const siteName = file.name.replace(/\.[^/.]+$/, ''); // 移除扩展名
        const sites = await getSites();
        
        sites[siteName] = {
          secret: secret,
          domains: [],
          createdAt: new Date().toISOString()
        };
        
        await saveSites(sites);
        successCount++;
      } else {
        failCount++;
      }
    } catch (error) {
      console.error(`处理文件 ${file.name} 失败:`, error);
      failCount++;
    }
  }
  
  await loadSites();
  showMessage(`导入完成！成功: ${successCount}, 失败: ${failCount}`);
  
  // 清空文件选择
  event.target.value = '';
}

async function extractSecretFromQR(file) {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();
    
    img.onload = function() {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      
      try {
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        
        if (code && code.data) {
          const otpauthUrl = code.data;
          if (otpauthUrl.startsWith('otpauth://totp/')) {
            const secretMatch = otpauthUrl.match(/secret=([A-Z2-7]+)/i);
            if (secretMatch) {
              resolve(secretMatch[1]);
              return;
            }
          }
        }
      } catch (error) {
        console.error('解析二维码失败:', error);
      }
      
      resolve(null);
    };
    
    img.onerror = () => resolve(null);
    img.src = URL.createObjectURL(file);
  });
}

function importGoogleAuth() {
  document.getElementById('import-google-qr').click();
}

async function handleGoogleQRImport(event) {
  const files = Array.from(event.target.files);
  if (files.length === 0) return;
  
  const sites = await getSites();
  let totalSuccessCount = 0;
  
  for (const file of files) {
    try {
      console.log(`处理文件: ${file.name}`);
      const googleData = await extractGoogleAuthFromQR(file);
      if (googleData && googleData.length > 0) {
        for (const account of googleData) {
          if (account.name && account.secret) {
            // 优先使用realIssuer，其次使用issuer
            let displayName = account.name;
            const finalIssuer = account.realIssuer || account.issuer;
            if (finalIssuer && finalIssuer !== account.name) {
              displayName = `${finalIssuer} (${account.name})`;
            }
            
            // 如果名称已存在，添加后缀区分
            let finalName = displayName;
            let counter = 1;
            while (sites[finalName]) {
              finalName = `${displayName}_${counter}`;
              counter++;
            }
            
            sites[finalName] = {
              secret: account.secret,
              domains: [],
              createdAt: new Date().toISOString()
            };
            totalSuccessCount++;
          }
        }
      }
    } catch (error) {
      console.error(`处理文件 ${file.name} 失败:`, error);
    }
  }
  
  if (totalSuccessCount > 0) {
    await saveSites(sites);
    await loadSites();
    showMessage(`Google验证器导入成功！共导入 ${totalSuccessCount} 个账户`);
  } else {
    showMessage('未能从二维码中解析到Google验证器数据');
  }
  
  event.target.value = '';
}

async function extractGoogleAuthFromQR(file) {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();
    
    img.onload = function() {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      
      try {
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        
        if (code && code.data && code.data.startsWith('otpauth-migration://')) {
          const accounts = parseGoogleAuthData(code.data);
          resolve(accounts);
        } else {
          resolve(null);
        }
      } catch (error) {
        console.error('解析Google验证器二维码失败:', error);
        resolve(null);
      }
    };
    
    img.onerror = () => resolve(null);
    img.src = URL.createObjectURL(file);
  });
}

function parseGoogleAuthData(url) {
  try {
    const urlObj = new URL(url);
    const data = urlObj.searchParams.get('data');
    if (!data) return [];
    
    console.log('开始解析Google验证器数据...');
    
    // URL解码 + Base64解码
    const decoded = decodeURIComponent(data);
    const binaryString = atob(decoded);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    
    console.log('总字节数:', bytes.length);
    
    const accounts = [];
    let pos = 0;
    let entryCount = 0;
    
    // 首先统计有多少个条目
    for (let i = 0; i < bytes.length - 1; i++) {
      if (bytes[i] === 0x0A && i + 1 < bytes.length) {
        entryCount++;
      }
    }
    console.log('检测到的条目数量:', entryCount);
    
    while (pos < bytes.length) {
      if (bytes[pos] === 0x0A && pos + 1 < bytes.length) {
        pos++; // 跳过0x0A
        
        // 读取长度（可能是多字节）
        let length = 0;
        let lengthBytes = 0;
        
        // 处理varint编码的长度
        while (pos < bytes.length && (bytes[pos] & 0x80) !== 0) {
          length |= (bytes[pos] & 0x7F) << (7 * lengthBytes);
          lengthBytes++;
          pos++;
        }
        if (pos < bytes.length) {
          length |= bytes[pos] << (7 * lengthBytes);
          pos++;
        }
        
        console.log(`条目 ${accounts.length + 1}: 位置=${pos}, 长度=${length}`);
        
        if (pos + length <= bytes.length) {
          const entryBytes = bytes.slice(pos, pos + length);
          const account = parseAccountEntry(entryBytes, accounts.length + 1);
          if (account) {
            if (account.name && account.secret) {
              accounts.push(account);
              console.log(`成功解析条目: ${account.name}`);
            } else {
              console.warn(`条目信息不完整，已跳过，序号=${accounts.length + 1}`);
            }
          }
          pos += length;
        } else {
          console.error(`条目长度超出范围: pos=${pos}, length=${length}, total=${bytes.length}`);
          break;
        }
      } else {
        pos++;
      }
    }
    
    console.log(`解析完成，共得到 ${accounts.length} 个账户`);
    return accounts;
  } catch (error) {
    console.error('解析Google验证器数据失败:', error);
    return [];
  }
}

function parseAccountEntry(bytes, entryIndex) {
  let pos = 0;
  const account = {};
  
  console.log(`  解析条目 ${entryIndex}:`);
  
  while (pos < bytes.length) {
    if (pos >= bytes.length) break;
    
    const fieldTag = bytes[pos];
    pos++;
    
    console.log(`    字段标签: 0x${fieldTag.toString(16)} (${fieldTag})`);
    
    if (fieldTag === 0x0A) { // 密钥字段
      if (pos >= bytes.length) break;
      const keyLength = bytes[pos];
      pos++;
      if (pos + keyLength <= bytes.length) {
        const keyBytes = bytes.slice(pos, pos + keyLength);
        account.secret = toBase32(keyBytes);
        pos += keyLength;
      }
      
    } else if (fieldTag === 0x12) { // 名称字段
      if (pos >= bytes.length) break;
      const nameLength = bytes[pos];
      pos++;
      if (pos + nameLength <= bytes.length) {
        const nameBytes = bytes.slice(pos, pos + nameLength);
        account.name = new TextDecoder('utf-8').decode(nameBytes);
        pos += nameLength;
      }
      
    } else if (fieldTag === 0x20) { // 类型字段
      if (pos >= bytes.length) break;
      account.type = bytes[pos];
      console.log(`    类型: ${account.type}`);
      pos++;
      
    } else if (fieldTag === 0x28) { // 算法字段
      if (pos >= bytes.length) break;
      account.algorithm = bytes[pos];
      console.log(`    算法: ${account.algorithm}`);
      pos++;
      
    } else if (fieldTag === 0x30) { // 位数字段
      if (pos >= bytes.length) break;
      account.digits = bytes[pos];
      console.log(`    位数: ${account.digits}`);
      pos++;
      
    } else if (fieldTag === 0x42) { // 发行者字段
      if (pos >= bytes.length) break;
      const issuerLength = bytes[pos];
      pos++;
      if (pos + issuerLength <= bytes.length) {
        const issuerBytes = bytes.slice(pos, pos + issuerLength);
        const issuerHex = Array.from(issuerBytes).map(b => b.toString(16).padStart(2, '0')).join('');
        console.log(`    发行者十六进制: ${issuerHex}`);
        
        // 使用映射表解析发行者名称
        const decodedIssuer = decodeIssuerFromHex(issuerHex);
        if (decodedIssuer) {
          account.issuer = decodedIssuer;
          console.log(`    解码后的发行者: ${account.issuer}`);
        } else {
          console.log(`    未找到对应的发行者名称`);
        }
        
        pos += issuerLength;
      }
      
    } else if (fieldTag === 0x1a) { // 可能是真正的发行者名称
      if (pos >= bytes.length) break;
      const issuerLength = bytes[pos];
      pos++;
      if (pos + issuerLength <= bytes.length) {
        const issuerBytes = bytes.slice(pos, pos + issuerLength);
        try {
          const issuerText = new TextDecoder('utf-8', {fatal: false}).decode(issuerBytes);
          // 检查是否为有效的文本内容
          if (issuerText && issuerText.trim() && !/^[a-f0-9]+$/.test(issuerText.trim())) {
            account.realIssuer = issuerText.trim();
              } else {
            }
        } catch (e) {
          console.log(`    0x1a字段解析失败`);
        }
        pos += issuerLength;
      }
    } else {
      // 未知字段，尝试跳过
      console.log(`    未知字段: 0x${fieldTag.toString(16)}`);
      if (pos < bytes.length) {
        // 尝试读取长度并跳过
        const length = bytes[pos];
        pos++;
        if (pos + length <= bytes.length) {
          pos += length;
        }
      }
    }
  }
  
  return account;
}

function toBase32(bytes) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let result = '';
  let buffer = 0;
  let bitsLeft = 0;
  
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bitsLeft += 8;
    
    while (bitsLeft >= 5) {
      result += alphabet[(buffer >> (bitsLeft - 5)) & 31];
      bitsLeft -= 5;
    }
  }
  
  if (bitsLeft > 0) {
    result += alphabet[(buffer << (5 - bitsLeft)) & 31];
  }
  
  return result;
}

function decodeIssuerFromHex(hexString) {
  // 根据你提供的信息创建映射表
  const issuerMap = {
    'afb85a1732055877788': 'Audiences',
    '2e429b1732055573651': 'TTG',
    // 可以继续添加更多映射
  };
  
  return issuerMap[hexString] || null;
}

function decodeHexToText(hexString) {
  // 尝试多种解码方式
  
  // 方式1: 直接将十六进制转为字符
  try {
    let result = '';
    for (let i = 0; i < hexString.length; i += 2) {
      const hex = hexString.substr(i, 2);
      const charCode = parseInt(hex, 16);
      if (charCode >= 32 && charCode <= 126) { // 可打印ASCII字符
        result += String.fromCharCode(charCode);
      }
    }
    if (result.length > 0) {
      console.log(`    方式1解码结果: ${result}`);
      return result;
    }
  } catch (e) {}
  
  // 方式2: 尝试Base64解码
  try {
    const bytes = [];
    for (let i = 0; i < hexString.length; i += 2) {
      bytes.push(parseInt(hexString.substr(i, 2), 16));
    }
    const base64 = btoa(String.fromCharCode.apply(null, bytes));
    const decoded = atob(base64);
    if (decoded && /^[\x20-\x7E\u4e00-\u9fff]+$/.test(decoded)) {
      console.log(`    方式2解码结果: ${decoded}`);
      return decoded;
    }
  } catch (e) {}
  
  // 方式3: 尝试UTF-8解码
  try {
    const bytes = [];
    for (let i = 0; i < hexString.length; i += 2) {
      bytes.push(parseInt(hexString.substr(i, 2), 16));
    }
    const decoded = new TextDecoder('utf-8').decode(new Uint8Array(bytes));
    if (decoded && decoded.trim()) {
      console.log(`    方式3解码结果: ${decoded}`);
      return decoded.trim();
    }
  } catch (e) {}
  
  return null;
}

function toggleSelectAll() {
  const selectAll = document.getElementById('select-all');
  const checkboxes = document.querySelectorAll('.site-checkbox');
  
  checkboxes.forEach(checkbox => {
    checkbox.checked = selectAll.checked;
  });
  
  updateDeleteButton();
}

function updateDeleteButton() {
  const checkboxes = document.querySelectorAll('.site-checkbox');
  const checkedBoxes = document.querySelectorAll('.site-checkbox:checked');
  const deleteBtn = document.getElementById('delete-selected-btn');
  const selectAll = document.getElementById('select-all');
  
  // 更新按钮文本和状态
  if (checkedBoxes.length > 0) {
    deleteBtn.textContent = `删除选中 (${checkedBoxes.length})`;
    deleteBtn.disabled = false;
  } else {
    deleteBtn.textContent = '删除选中';
    deleteBtn.disabled = true;
  }
  
  // 更新全选状态
  if (checkedBoxes.length === 0) {
    selectAll.indeterminate = false;
    selectAll.checked = false;
  } else if (checkedBoxes.length === checkboxes.length) {
    selectAll.indeterminate = false;
    selectAll.checked = true;
  } else {
    selectAll.indeterminate = true;
    selectAll.checked = false;
  }
}

async function deleteSelected() {
  const checkedBoxes = document.querySelectorAll('.site-checkbox:checked');
  const siteNames = Array.from(checkedBoxes).map(cb => cb.dataset.site);
  
  if (siteNames.length === 0) return;
  
  if (!confirm(`确定要删除选中的 ${siteNames.length} 个站点吗？`)) {
    return;
  }
  
  const sites = await getSites();
  siteNames.forEach(siteName => {
    delete sites[siteName];
  });
  
  await saveSites(sites);
  await loadSites();
  
  showMessage(`成功删除 ${siteNames.length} 个站点！`);
}

// 恢复上次导入/覆盖前自动保存的备份（备份保留，直到下次导入覆盖它）
async function restoreBackup() {
  let status;
  try {
    status = await totpGetStorageStatus();
  } catch (e) {
    alert('读取备份信息失败，请刷新后重试');
    return;
  }
  if (!status.hasBackup) {
    alert('没有可恢复的备份');
    return;
  }
  const when = status.backupTime || '未知时间';
  if (!confirm(`将用 ${when} 的备份（${status.backupCount} 个站点）替换当前配置。\n当前配置不会另行备份。确定恢复吗？`)) {
    return;
  }
  try {
    await totpRestoreBackup();
  } catch (e) {
    alert('恢复失败，请稍后重试');
    return;
  }
  await loadSites();
  refreshStorageStatus();
  showMessage('已恢复备份');
}

// 显式清理共享的 chrome.storage.sync 旧数据；迁移本身从不自动删除
async function clearSyncSites() {
  const ok = confirm(
    '此操作会删除浏览器同步存储（sync）里旧版本的 TOTP 密钥（不影响本机已迁移的数据）。\n' +
    '请确认其它设备都已经升级到当前版本，否则那些设备升级后将读不到旧的同步密钥。\n\n' +
    '确定要继续吗？'
  );
  if (!ok) return;
  try {
    await totpClearSyncSites();
  } catch (e) {
    alert('清空同步旧数据失败，请稍后重试');
    return;
  }
  refreshStorageStatus();
  showMessage('已清空同步存储里的旧密钥');
}

// 保存编辑
async function saveEdit(originalName) {
  const newName = document.getElementById(`edit-name-${originalName}`).value.trim();
  const secretInput = document.getElementById(`edit-secret-${originalName}`).value.trim().toUpperCase();
  const domainsText = document.getElementById(`edit-domains-${originalName}`).value.trim();
  
  if (!newName) {
    alert('请填写站点名称');
    return;
  }

  const parsed = parseDomains(domainsText);
  if (parsed.invalid.length > 0) {
    alert('以下域名格式不正确，已忽略：\n' + parsed.invalid.join('\n'));
  }
  const domains = parsed.valid;
  document.getElementById(`edit-domains-${originalName}`).value = domains.join(', ');
  
  let sites;
  try {
    sites = await getSites();
  } catch (e) {
    alert('读取站点配置失败，请刷新后重试（不会覆盖已有数据）');
    return;
  }
  const existing = sites[originalName];
  const secret = secretInput || (existing && existing.secret) || '';
  if (!secret) {
    alert('请填写密钥（留空表示保留原密钥，但原站点不存在）');
    return;
  }
  if (!isValidBase32Secret(secret)) {
    alert('密钥格式不正确，请使用Base32格式（A-Z, 2-7）');
    return;
  }
  
  // 如果名称改变了，删除原名称
  if (originalName !== newName) {
    delete sites[originalName];
  }
  
  sites[newName] = {
    secret: secret,
    domains: domains,
    createdAt: (existing && existing.createdAt) || new Date().toISOString()
  };
  
  try {
    await saveSites(sites);
  } catch (e) {
    alert('保存失败：无法安全写入本地存储，请稍后重试');
    return;
  }
  await loadSites();
  refreshStorageStatus();
  
  showMessage('站点修改成功！');
}

// 取消编辑
function cancelEdit(siteName) {
  const nameInput = document.getElementById(`edit-name-${siteName}`);
  if (nameInput) {
    const editForm = nameInput.closest('.site-item');
    if (editForm) editForm.remove();
  }

  // 显示原站点项
  const siteItems = document.querySelectorAll('.site-item');
  for (const item of siteItems) {
    const editBtn = item.querySelector('.edit-btn');
    if (editBtn && editBtn.dataset.site === siteName) {
      item.style.display = 'flex';
      break;
    }
  }
}
