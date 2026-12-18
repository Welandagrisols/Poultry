AGRISOLS LAYER MANAGER

1. Supabase > SQL Editor: run the four files in sql/ in order (1, 2, 3, 4).
   If asked about Row Level Security, choose "Run and enable RLS".
2. Open config.js. Replace PASTE_PROJECT_URL and PASTE_ANON_KEY (anon or publishable key only, never service_role).
3. Upload every file to a private GitHub repo. The workflow must be at .github/workflows/apk.yml.
   If your phone cannot upload hidden folders, use "Add file > Create new file", type
   .github/workflows/apk.yml and paste the contents of apk.yml.
4. Actions tab > Build APK > download layer-manager-apk > install.
5. Staff: create each login in Supabase > Authentication > Add user, then add them in the app under Staff.
