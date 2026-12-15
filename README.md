# Dünya Fethi

Her gün herkes oy verir: **bugün kim kimi işgal etsin?** Kazanan komşusunu yutar, harita renk değiştirir. Sonunda tek bir imparatorluk kalır. Harita 1999 dünyasıdır (190 devlet).

- `index.html`, `app.js`, `config.js`: gerçek oyunculu site (Google ile giriş, Supabase)
- `supabase.sql`: veritabanı, oy kuralları ve her gün 21:00'de (TSİ) çalışan kapanış
- `world1999.json`, `adj.json`: 1999 haritası ve komşuluklar
- `demo/`: sunucusuz demo, sanal oyuncularla tek tarayıcıda oynanır
- `tools/`: haritayı ve komşulukları üreten betikler

Bu klasördeki site Google ile giriş yapan gerçek oyuncularla çalışır. Oylar Supabase'de (ücretsiz veritabanı + giriş servisi) tutulur. Oylama her gün 21:00'de (Türkiye saati) kendiliğinden kapanır.

Dosyalar:
- `index.html`, `app.js`: site
- `config.js`: Supabase adresini ve anahtarını yazacağınız tek dosya
- `world1999.json`, `adj.json`: 1999 haritası ve komşuluklar
- `supabase.sql`: veritabanı kurulumu (tablolar, oy kuralları, günlük kapanış)

Toplam süre yaklaşık 20-30 dakika. Hepsi ücretsiz.

## 1. Supabase projesi aç
1. https://supabase.com adresinde hesap açın, **New project** deyin. Bölge olarak Frankfurt (Central EU) seçin.
2. Proje açılınca soldaki **SQL Editor**'e girin, `supabase.sql` dosyasının tamamını yapıştırıp **Run** deyin.
   - Sondaki `create extension pg_cron` satırı hata verirse: **Database > Extensions** bölümünden `pg_cron`'u açın ve dosyanın son iki satırını tekrar çalıştırın.
3. **Project Settings > API** bölümünden **Project URL** ve **anon public** anahtarını `config.js` dosyasına yazın. (`service_role` anahtarını asla yazmayın.)

## 2. Google ile girişi aç
1. https://console.cloud.google.com adresinde yeni bir proje açın.
2. **APIs & Services > OAuth consent screen**: tür "External", uygulama adı "Dünya Fethi". Ayarlar bitince uygulamayı **yayınlayın (In production)**; yoksa sadece test kullanıcıları girebilir.
3. **APIs & Services > Credentials > Create credentials > OAuth client ID**: tür "Web application".
   - Authorized redirect URI: `https://PROJENIZ.supabase.co/auth/v1/callback` (Supabase'deki Google ayar sayfası bu adresi size hazır gösterir).
4. Çıkan **Client ID** ve **Client secret**'ı Supabase'de **Authentication > Sign In / Providers > Google** bölümüne yapıştırıp Google'ı etkinleştirin.

## 3. Siteyi yayınla
En kolayı Netlify Drop:
1. https://app.netlify.com/drop adresine girin, bu klasörü (config.js doldurulmuş haliyle) sürükleyip bırakın.
2. Size `https://bir-isim.netlify.app` gibi bir adres verir. Site ayarlarından adı `dunyafethi` gibi değiştirebilirsiniz.
3. Supabase'de **Authentication > URL Configuration**: **Site URL** alanına bu adresi yazın, **Redirect URLs** listesine de ekleyin.

## 4. Dene
- Siteyi açın, Google ile girin, oy verin.
- Günü beklemeden kapanışı denemek için SQL Editor'de: `select public.close_day();`

## Yönetim komutları (SQL Editor)
- Bugünün oylarını gör: `select * from public.tally();`
- Kapanış saatini değiştir (örnek 20:00 TSİ = 17:00 UTC): `select cron.schedule('dunya-fethi-gun-sonu', '0 17 * * *', 'select public.close_day()');`
- Oyunu baştan başlat:
  ```sql
  delete from public.votes; delete from public.log;
  update public.owners set emp = t;
  update public.game set day = 1, winner = null, started_at = now();
  ```

## Notlar
- Her Google hesabının günde 1 oyu var. Kimin neye oy verdiği gizli, sitede sadece toplamlar görünür.
- Supabase ücretsiz planı ayda 50.000 aktif kullanıcıya kadar yeter; 10.000 hedefi için yeterli.
- Saldırı kuralları (komşuluk, oyun bitti mi) veritabanında da kontrol edilir; sitede oynanarak hile yapılamaz.
