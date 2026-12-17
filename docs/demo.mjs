import { checklist, trim, wordCount } from "./analysis.mjs";

const cliches = [
  "kendimi geliştirmek", "fark yaratmak", "hayallerimi gerçekleştirmek",
  "çocukluğumdan beri", "büyük bir fırsat", "en büyük hayalim",
  "kendimi bildim bileli",
  "ülkeme faydalı",
  "topluma faydalı",
  "faydalı bir birey",
  "ülkeme hizmet",
  "insanlara yardım etmeyi seven",
  "yüzünü güldür",
  "önemi tartışılmaz",
  "tartışılmaz bir gerçek",
  "hayatımın dönüm noktası",
  "sınırlarımı zorla",
  "potansiyelimi",
  "en iyi versiyon",
  "elimden gelenin en iyisini",
  "hayatımı değiştir",
  "gurur kaynağı",
];
const claims = /başarılı|lider|etkili|yetenek|beceri|disiplin|çalışkan|azimli|sorumluluk sahibi|özverili|hırslı|kararlı|çok yönlü|takım oyuncusu/u;
// Cümle sonundaki edilgen fiil öğrencinin kendi rolünü gizler: "şenlik düzenlendi" yerine "şenliği düzenledim".
const passive = /(?<![\p{L}\p{N}_])(?!(?:bildi|buldu|güldü|sildi|kıldı)(?![\p{L}\p{N}_]))[\p{L}\p{N}_]*(?:[ıiuü]l|(?:düzenle|hazırla|sağla|tamamla|planla|destekle|başla|kutla|gözle|belirle|ödüllendiril)n)(?:dı|di|du|dü|mıştır|miştir|muştur|müştür|mıştı|mişti|muştu|müştü)[.!?]*$/u;
const evidencePattern = /\p{Nd}|(?<![\p{L}\p{N}_])(?:proje|atölye|araştırma|staj|gönüllü|rapor|ekip)/u;
const stopWords = new Set(["program", "programa", "programın", "başvuru", "olarak", "kendi", "birlikte"]);
const lowerTurkish = (text) => text.replaceAll("I", "ı").replaceAll("İ", "i").toLowerCase();
const words = (text) => text.match(/[\p{L}\p{Nl}\p{No}]{5,}/gu) ?? [];
// Konu dışı: soru, program ve deneyimlerle hiçbir ortak kök (ilk 5 harf) taşımayan, hedef/kanıt/gelecek
// işareti de olmayan uzun cümle. Taslak bağlamla hiç örtüşmüyorsa kural çalışmaz (kısa program metni).
const anchors = /istiyorum|hedef|ilgi|başvur|öğren|sonra|gelecek|katkı|amacım|neden|çünkü/u;
const stems = (text) => new Set(words(text).filter((word) => !stopWords.has(word)).map((word) => word.slice(0, 5)));
const offTopicLimit = 2;

export function demoResponse(form) {
  const lower = lowerTurkish(form.taslak);
  const motivation = /istiyorum|hedef|ilgim|başvuruyorum|öğrenmek/.test(lower);
  const timing = /bu yıl|şimdi|dönem|sonrasında|son sınıf/.test(lower);
  const evidence = evidencePattern.test(lower);
  const outcome = /sonuc|tamamla|ölçt|ulaşt|teslim|yayımla|sundum/.test(lower);
  const program = new Set(words(lowerTurkish(`${form.program_adi} ${form.program_aciklamasi}`)));
  const matches = [...new Set(words(lower))].filter((word) => !stopWords.has(word) && program.has(word));
  const future = /sonra|gelecek|aktaracağ|paylaşacağ|uygulayacağ/.test(lower);
  const action = /atölye|oturum|sunum|kılavuz|rapor|eğitim/.test(lower);

  const section = (score, present, missing, question) => ({
    puan: score, gerekce: score ? present : missing, soru: question,
  });
  const sections = {
    motivasyon: section(
      2 * motivation + timing, "Taslakta bir hedef veya zamanlama işareti var.",
      "Alana ilgin ve başvuru zamanlaman taslakta belirsiz.",
      "Bu alana yönelmene ne sebep oldu ve neden şimdi başvuruyorsun?",
    ),
    kanit: section(
      Number(evidence) + Number(outcome) + Number(/\p{Nd}/u.test(lower)),
      "Taslakta bir deneyim, ölçü veya sonuç işareti var.",
      "Taslakta somut bir deneyim veya sonuç görünmüyor.",
      "Hangi deneyimde ne yaptın ve sonucunu nasıl gözlemledin?",
    ),
    uyum: section(
      Math.min(2, matches.length), "Taslak ve program açıklamasında ortak sözcükler var.",
      "Programla bağlantıyı görünür kılan bir ayrıntı bulunamadı.",
      "Program metnindeki hangi imkân, üzerinde çalıştığın hangi hedefe uyuyor?",
    ),
    gelecek: section(
      2 * future + Number(future && action), "Taslakta geleceğe dönük bir ifade var.",
      "Program sonrasındaki planın taslakta görünmüyor.",
      "Programdan sonra öğrendiklerini kiminle, hangi ilk adımla paylaşacaksın?",
    ),
  };
  const context = stems(lowerTurkish(`${form.soru} ${form.program_adi} ${form.program_aciklamasi} ${form.deneyimler}`));
  const draftStems = stems(lower);
  const topicCheck = [...draftStems].some((stem) => context.has(stem));
  let offTopic = 0;
  const weak = [];
  const sentences = /[^\n]+?(?:[!?]+|\.(?![^\u0009-\u000d\u001c-\u0020\u0085\p{Z}])|(?=\n|$))/gu;
  for (const [match] of form.taslak.matchAll(sentences)) {
    const sentence = trim(match);
    if (!sentence) continue;
    const plain = lowerTurkish(sentence);
    let issue;
    if (cliches.some((item) => plain.includes(item))) {
      issue = ["genel/klişe", "Bu ifade sana özgü bir neden göstermiyor.",
        "[Seni başvuruya yönelten deneyim] sırasında [ilgini çeken konuyu] fark ettim."];
    } else if (wordCount(sentence) > 28) {
      issue = ["uzun", "Cümlenin ana fikrini takip etmek zorlaşıyor.",
        "[Cümlenin ana fikri]. [Bu fikri destekleyen tek ayrıntı]."];
    } else if (claims.test(plain) && !evidencePattern.test(plain)) {
      issue = ["kanıtsız iddia", "Bu iddiayı destekleyen bir eylem veya sonuç görünmüyor.",
        "[Deneyim] sırasında [üstlendiğin görev] ile [gözlemlediğin sonuç] elde ettim."];
    } else if (passive.test(plain)) {
      issue = ["pasif", "Edilgen fiil işi kimin yaptığını gizliyor; senin rolün görünmüyor.",
        "[Etkinliği] [kimlerle] birlikte [düzenledim/hazırladım]; ben [üstlendiğin görev] yaptım."];
    } else if (topicCheck && offTopic < offTopicLimit && wordCount(sentence) >= 8 && !anchors.test(plain)
        && ![...stems(plain)].some((stem) => context.has(stem))) {
      offTopic += 1;
      issue = ["konu dışı", "Bu cümle soruyla, programla veya deneyimlerinle bağlantı kurmuyor.",
        "[Bu ayrıntı] bana [soruyla ilgili kazanım] kazandırdı; programda [ilgili imkân] ile sürdürmek istiyorum."];
    } else {
      continue;
    }
    const [kind, explanation, suggestion] = issue;
    weak.push({ alinti: sentence, tur: kind, aciklama: explanation, oneri: suggestion });
    if (weak.length === 12) break;
  }
  return { bolumler: sections, zayif_cumleler: weak, kontrol_listesi: [...checklist] };
}
