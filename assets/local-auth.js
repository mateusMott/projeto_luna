(() => {
  'use strict';

  const LEGACY_PROFILES = 'luna-profiles-v1';
  const SESSION = 'luna-account-session-v1';
  const VAULT_CHECK = 'luna-profile-v1';
  const base = new URL('../', document.currentScript.src);
  const project = globalThis.LunaAuthConfig;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  let session = null;
  let profile = null;
  let keyPromise = null;
  let vaultDb = null;

  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION) || 'null');
    if (saved?.account && saved.id && saved.email && saved.key) {
      session = saved;
      profile = { id: saved.id, name: saved.email };
    }
  } catch {
    sessionStorage.removeItem(SESSION);
  }
  sessionStorage.removeItem('luna-session-v1');

  function encode(bytes) {
    const input = new Uint8Array(bytes);
    let binary = '';
    for (let offset = 0; offset < input.length; offset += 8192) {
      binary += String.fromCharCode(...input.subarray(offset, offset + 8192));
    }
    return btoa(binary);
  }

  const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
  const importKey = bytes => crypto.subtle.importKey('raw', bytes, 'AES-GCM', true, ['encrypt', 'decrypt']);

  async function seal(value, key, id) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const params = { name: 'AES-GCM', iv, additionalData: encoder.encode(id) };
    const data = await crypto.subtle.encrypt(params, key, encoder.encode(JSON.stringify(value)));
    return { v: 1, iv: encode(iv), data: encode(data) };
  }

  async function unseal(value, key, id) {
    if (value?.v !== 1) throw Error('Dados de perfil inválidos.');
    const params = { name: 'AES-GCM', iv: decode(value.iv), additionalData: encoder.encode(id) };
    const data = await crypto.subtle.decrypt(params, key, decode(value.data));
    return JSON.parse(decoder.decode(data));
  }

  async function derive(password, salt) {
    const material = await crypto.subtle.importKey(
      'raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: decode(salt), iterations: 600000, hash: 'SHA-256' },
      material, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']
    );
  }

  function legacyProfiles() {
    try {
      const stored = JSON.parse(localStorage.getItem(LEGACY_PROFILES) || '[]');
      return Array.isArray(stored)
        ? stored.filter(item => typeof item?.id === 'string' && typeof item.name === 'string')
        : [];
    } catch {
      return [];
    }
  }

  async function unlockLegacy(id, password) {
    const legacy = legacyProfiles().find(item => item.id === id);
    try {
      const key = await derive(password, legacy.salt);
      if (await unseal(legacy.check, key, id) === VAULT_CHECK) return { key, check: legacy.check };
    } catch {
      // The legacy record is kept intact when its credentials cannot be verified.
    }
    throw Error('Confira o perfil antigo e a senha que você usava neste navegador.');
  }

  function openVaults() {
    if (vaultDb) return Promise.resolve(vaultDb);
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('luna-account-vaults-v1', 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('vaults', { keyPath: 'account' });
        store.createIndex('profileId', 'id', { unique: true });
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          if (vaultDb === db) vaultDb = null;
        };
        vaultDb = db;
        resolve(db);
      };
    });
  }

  async function getVault(key, index) {
    const db = await openVaults();
    return new Promise((resolve, reject) => {
      const store = db.transaction('vaults').objectStore('vaults');
      const request = (index ? store.index(index) : store).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function saveVault(vault, previous) {
    const db = await openVaults();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('vaults', 'readwrite');
      const store = transaction.objectStore('vaults');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error || Error('Seu espaço mudou em outra aba. Tente entrar novamente.'));
      if (!previous) {
        store.add(vault);
        return;
      }
      const request = store.get(vault.account);
      request.onsuccess = () => {
        if (request.result?.wrappedKey.data === previous.wrappedKey.data) store.put(vault);
        else transaction.abort();
      };
    });
  }

  async function wrapVaultKey(vault, key, password) {
    const salt = encode(crypto.getRandomValues(new Uint8Array(16)));
    const wrappingKey = await derive(password, salt);
    const rawKey = encode(await crypto.subtle.exportKey('raw', key));
    const wrappedKey = await seal(rawKey, wrappingKey, vault.account);
    return { ...vault, salt, wrappedKey };
  }

  async function unwrapVaultKey(vault, password) {
    const wrappingKey = await derive(password, vault.salt);
    const rawKey = await unseal(vault.wrappedKey, wrappingKey, vault.account);
    return importKey(decode(rawKey));
  }

  async function openAccountVault(account, password, options) {
    const { legacyId, legacyPassword, previousPassword } = options;
    const existing = await getVault(account);
    if (existing) {
      try {
        return { vault: existing, key: await unwrapVaultKey(existing, password) };
      } catch {
        if (!previousPassword) {
          throw Object.assign(Error('A conta foi autenticada. Informe a senha anterior para abrir as notas deste navegador.'), { code: 'previous_password_required' });
        }
      }
      let key;
      try {
        key = await unwrapVaultKey(existing, previousPassword);
      } catch {
        throw Object.assign(Error('A senha anterior das notas está incorreta.'), { code: 'previous_password_required' });
      }
      const vault = await wrapVaultKey(existing, key, password);
      await saveVault(vault, existing);
      return { vault, key };
    }

    const id = legacyId || crypto.randomUUID();
    let key, check;
    if (legacyId) {
      ({ key, check } = await unlockLegacy(legacyId, legacyPassword));
    } else {
      key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
      check = await seal(VAULT_CHECK, key, id);
    }
    const vault = await wrapVaultKey({ account, id, check }, key, password);
    try {
      await saveVault(vault);
    } catch (error) {
      if (error.name !== 'ConstraintError') throw error;
      const concurrent = await getVault(account);
      if (concurrent) return openAccountVault(account, password, options);
      throw Error('Esse perfil antigo já está vinculado a outra conta neste navegador.');
    }
    return { vault, key };
  }

  async function requestAuth(path, credentials) {
    if (!project) throw Error('O login online do Luna ainda precisa ser configurado.');
    let response;
    try {
      response = await fetch(new URL('auth/v1/' + path, project.url + '/'), {
        method: 'POST',
        headers: { apikey: project.publishableKey, 'Content-Type': 'application/json' },
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify(credentials)
      });
    } catch {
      throw Error('Não foi possível acessar o serviço de contas. Confira a conexão e tente novamente.');
    }
    const data = await response.json().catch(() => null);
    if (response.ok && data) return data;
    if (response.status === 429) throw Error('Muitas tentativas. Aguarde um pouco e tente novamente.');
    const code = data?.error_code || data?.code;
    if (code === 'email_address_not_authorized') throw Error('O serviço de e-mail ainda não envia confirmações para esse endereço.');
    if (code === 'email_not_confirmed') {
      throw Object.assign(Error('Confirme o e-mail do cadastro antes de entrar.'), { code });
    }
    if (code === 'invalid_credentials') throw Error('E-mail ou senha incorretos.');
    if (code === 'weak_password') throw Error('Escolha uma senha mais forte para criar a conta.');
    if (code === 'email_address_invalid') throw Error('Confira o endereço de e-mail.');
    if (code === 'user_already_exists' || code === 'email_exists') {
      throw Error('Já existe uma conta com esse e-mail. Use a opção Entrar.');
    }
    throw Error('O serviço de contas não conseguiu concluir a solicitação. Tente novamente.');
  }

  async function start(user, password, options) {
    const account = project.url + '/' + user.id;
    const { vault, key } = await openAccountVault(account, password, options);
    const saved = { account, id: vault.id, email: user.email, key: encode(await crypto.subtle.exportKey('raw', key)) };
    if (options.legacyId && options.legacyId !== vault.id) {
      if (await getVault(options.legacyId, 'profileId')) {
        throw Error('Esse perfil antigo já está vinculado a outra conta neste navegador.');
      }
      const legacy = await unlockLegacy(options.legacyId, options.legacyPassword);
      saved.recovery = { id: options.legacyId, key: encode(await crypto.subtle.exportKey('raw', legacy.key)) };
    }
    sessionStorage.setItem(SESSION, JSON.stringify(saved));
    location.assign(new URL('app/', base));
  }

  async function authenticate(email, password, options, creating) {
    email = email.trim().toLowerCase();
    if (creating && ([...password].length < 10 || password.length > 256)) {
      throw Error('Use uma senha de 10 a 256 caracteres.');
    }
    const endpoint = creating
      ? 'signup?' + new URLSearchParams({ redirect_to: base.href })
      : 'token?grant_type=password';
    const result = await requestAuth(endpoint, { email, password });
    if (creating && !result.access_token) return false;
    if (!result.access_token || typeof result.user?.id !== 'string' || typeof result.user.email !== 'string') {
      throw Error('O serviço de contas não retornou uma sessão válida.');
    }
    try {
      await start(result.user, password, options);
    } catch (error) {
      if (creating) error.accountCreated = true;
      throw error;
    }
    return true;
  }

  async function resendConfirmation(email) {
    const endpoint = 'resend?' + new URLSearchParams({ redirect_to: base.href });
    await requestAuth(endpoint, { email: email.trim().toLowerCase(), type: 'signup' });
  }

  function readLegacyRecord(id) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('luna-profile-db-' + id);
      let missing = false;
      open.onupgradeneeded = () => {
        missing = true;
        open.transaction.abort();
      };
      open.onerror = () => {
        if (missing) resolve(null);
        else reject(open.error);
      };
      open.onblocked = () => reject(Error('Feche as outras abas do Luna antes de recuperar as notas antigas.'));
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction('records');
          const request = tx.objectStore('records').get('luna-profile-state-v1');
          tx.oncomplete = () => { db.close(); resolve(request.result ?? null); };
          tx.onabort = () => { db.close(); reject(tx.error); };
        } catch (error) {
          db.close();
          reject(error);
        }
      };
    });
  }

  async function readLegacyRecovery() {
    if (!hasSession() || !session.recovery) return null;
    const { id, key } = session.recovery;
    if (await getVault(id, 'profileId')) {
      throw Error('Esse perfil antigo já está vinculado a outra conta neste navegador.');
    }
    const record = await readLegacyRecord(id);
    if (!record) return { id, data: null };
    if (record.data?.__lunaProfile !== 1) throw Error('As notas do perfil antigo estão em um formato desconhecido.');
    return { id, data: await unseal(record.data, await importKey(decode(key)), id) };
  }

  function clearLegacyRecovery() {
    if (!hasSession() || !session.recovery) return;
    delete session.recovery;
    sessionStorage.setItem(SESSION, JSON.stringify(session));
  }

  function hasSession() {
    return Boolean(session && sessionStorage.getItem(SESSION));
  }

  function signOut() {
    sessionStorage.removeItem(SESSION);
    session = null;
    profile = null;
    keyPromise = null;
    location.replace(base);
  }

  async function requireSession() {
    try {
      if (!hasSession()) throw Error();
      const vault = await getVault(session.account);
      if (vault?.id !== session.id) throw Error();
      keyPromise ||= importKey(decode(session.key));
      if (await unseal(vault.check, await keyPromise, vault.id) !== VAULT_CHECK) throw Error();
      return true;
    } catch {
      signOut();
      return false;
    }
  }

  window.LunaAuth = {
    get profile() { return profile; },
    available: Boolean(project),
    legacyProfiles: () => legacyProfiles().map(({ id, name }) => ({ id, name })),
    signIn: (email, password, options) => authenticate(email, password, options, false),
    register: (email, password, options) => authenticate(email, password, options, true),
    resendConfirmation,
    hasSession,
    readLegacyRecovery,
    clearLegacyRecovery,
    requireSession,
    signOut,
    async pack(data) {
      if (!profile || !keyPromise) throw Error('Sessão encerrada.');
      return { __lunaProfile: 1, ...await seal(data, await keyPromise, profile.id) };
    },
    async unpack(data) {
      if (!profile || !keyPromise) throw Error('Sessão encerrada.');
      if (data?.__lunaProfile !== 1) throw Error('Dados não pertencem a um perfil criptografado.');
      return unseal(data, await keyPromise, profile.id);
    }
  };
})();
