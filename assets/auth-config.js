(() => {
  'use strict';

  // Public values from the Luna project in Supabase.
  const url = 'https://ghulzzmgpymwxvqnqqpi.supabase.co';
  const publishableKey = 'sb_publishable_MrlnIQdsnPB63GC4byW8sg_QkUGMKG-';

  globalThis.LunaAuthConfig = /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) &&
    /^sb_publishable_[\w-]+$/.test(publishableKey)
    ? Object.freeze({ url, publishableKey })
    : null;
})();
