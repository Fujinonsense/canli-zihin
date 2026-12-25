# Canlı zihin

![Yeni gökyüzü, kara delik ve token göstergesi](docs/pencere.jpg)

A mod for the Code tab of the Claude desktop app. A black hole beside the conversation eats every step Claude finishes and grows through the masses of real black holes. Behind it stands a Milky Way sky that it bends. `/token` shows the tokens you spent in the last 5 hours, 24 hours, 7 days and 30 days, and each step is drawn as a card: the change with an undo button, the tests, the place Claude looked at. The interface is in Turkish.

## Kurulum / Install

Masaüstü uygulamasında (desktop app): mesaj kutusunun yanındaki **+**, **Plugins**, **Add marketplace**, `Fujinonsense/canli-zihin`, sonra **Add plugin**.

Terminaldeki bir Claude Code oturumunda (terminal session):

```
/plugin install canli-zihin --marketplace Fujinonsense/canli-zihin
```

Komut satırından (shell):

```
claude plugin install canli-zihin --marketplace Fujinonsense/canli-zihin
```

Yeni açılan sohbetler modu kendiliğinden yükler. Açık olanlara `/reload-plugins` yaz. Hareketli sahne her ekran kartında çalışır; güçlü kartta ekranın tam çözünürlüğünde, zayıf kartta daha düşük çözünürlükte çizilir.

## Neler yapar

Claude masaüstü uygulaması için canlı adımlar: Claude'un yaptığı iş, konuşmanın içinde kendi kartında görünür.

- **Görüntüye baktı:** bakılan yer resmin üstünde çerçevelenir, büyütülmüş hâli yanında durur. Claude'a bunun için `buyut` adında bir araç verir.
- **Kodu değiştirdi:** eski ve yeni yan yana, değişen kelimeler işaretli. **Geri al** düğmesi o değişikliği dosyadan çıkarır, dosyanın başka yerinde sonradan yapılanlara dokunmaz. Aynı yer yeniden değişmişse hiçbir şey yazmaz ve bunu söyler.
- **Testleri çalıştırdı:** her test bir çubuk, düşenler kırmızı ve adıyla. Bir önceki denemede düşen varsa altta ikinci bir sıra çıkar.
- **Ölçtü:** boyut, satır sayısı ya da süre listesi veren komutlar çubuk grafik olur.
- **Araştırdı:** bulunan kaynaklar listelenir, Claude'un gerçekten açtıkları yanar.

Bir satırda dörtten çok kart varsa son dördü görünür; satırı açınca hepsi kendi yerinde durur. Kart, komut bittiğinde çizilir.

**Kara delik.** Yazının sağındaki boşlukta durur ve Claude'un bitirdiği adımlarla büyür.

- Biten her adım, işin renginde bir yıldız olup içine düşer ve kütleyi artırır. Ağırlık, gerçek kara deliklerin sırasından geçer: 5 Güneş'ten TON 618'e.
- Hatasız adımlar seri yapar: 10'dan sonra puan iki, 25'ten sonra üç katı. Hata olunca disk bir an kızarır ve seri biter.
- Testlerin hepsi geçince ya da yeni bir boya ulaşınca kutuplardan ışık fışkırır.
- En az üç adımlık bir iş bitince gökyüzünden bir keşif çıkar. 24 tane var, dört nadirlikte. Albüm: `/gokyuzu` ya da göstergeye tıklamak.
- Boş gökyüzüne tıklayınca oradan bir yıldız atılır.
- Yan panel açılınca kara delik panelin arkasında kalmaz: yazışma alanına süzülür ve balonların arasında yavaşça gezinir.

Boşluk 38 karakterden darsa gösterge çizilmez. Bütün sohbetler aynı deliği besler. Kütle ve albüm bu bilgisayarda saklanır; seri her sohbetin kendisine aittir.

**Gökyüzü.** Arkada Samanyolu durur: yıldız bulutları, toz şeritleri, pembe ve mavi gaz, dört ayrı uzaklıkta yıldızlar, uzak galaksiler. Yavaşça kayar, kara deliğin yanından geçerken ışığı bükülür. Yazının altında kısılır. Ekran kartı sahneyi çizemezse ya da hareket azaltma açıksa aynı gökyüzü sabit durur.

![Token paneli, örnek sayılarla](docs/token.png)

**Harcadığın token.** Göstergenin altında son 24 saatin çubukları ve üç toplam durur: son 5 saat, bugün, son 7 gün. Üstüne tıklamak ya da `/token` yazmak paneli açar.

- Dört aralık var: 5 saat, 24 saat, 7 gün, 30 gün. Bir çubuğun üstüne gelince o dilimin sayısı yazar.
- Token üç türe ayrılır: yazdığı, yeni okuduğu ve önbellekten okuduğu. **Önbelleksiz göster** düğmesi, önbellekten okunanı toplamdan çıkarır.
- Altta modellerin payı ve planının sınırları durur.
- Sayılar bu bilgisayardaki Claude Code kayıtlarından gelir, alt ajanlar dahil. claude.ai sohbetleri ve başka bilgisayarlar sayılmaz.

**Sohbet paneli.** Sol alt köşede, kenar çubuğunun hemen sağında durur. Açık her sohbetin bir satırı var: adı, ne yaptığı, ne kadar süredir yaptığı ve altında o turun renkli zaman çizgisi. Seni bekleyenler üsttedir. Boşluk 23 karakterden darsa panel çizilmez.

**Mesaj kutusunun üstündeki satır** bu turu gösterir: ne yaptığı, adım sayısı, süre ve zaman çizgisi.

- Her şeyi kapatıp açmak için: `/canli-zihin` (o sohbette hemen, sonra açılan sohbetlerde de geçerli)
- Yalnız paneli gizleyip göstermek için: `/sohbetler`
- Ses, oturum başlığındaki hoparlöre basınca açılır.

Mod bilgisayardaki sohbet kayıtlarından yalnız araç adlarını, saatleri, model adlarını ve token sayılarını alır; yazışmalar saklanmaz, hiçbir şey dışarı gönderilmez. Mod, dosyaya yalnız **Geri al** düğmesine basınca yazar.
