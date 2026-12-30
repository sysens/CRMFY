import { PrismaClient } from "@prisma/client"

import { createPgAdapter } from "../lib/server/db/adapter"

const prisma = new PrismaClient({ adapter: createPgAdapter(process.env.DIRECT_URL || process.env.DATABASE_URL) })

// Seed qaysi admin workspace'iga yozilishini env orqali tanlang (repo'da hardcoded email yo'q).
function requireAdminEmail(): string {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  if (!email) {
    throw new Error("ADMIN_EMAIL is required: set it to the admin whose workspace should receive the seed data")
  }
  return email
}
const ADMIN_EMAIL: string = requireAdminEmail()
const UNI_NAME = "İstanbul Kent Üniversitesi"

interface ProgramData {
  name: string; faculty: string; degree: string; lang: string;
  duration: number; fee: number; hasDiplomaThesis: boolean;
}

const programs: ProgramData[] = [
  // DİŞ HEKİMLİĞİ FAKÜLTESİ
  { name:"Diş Hekimliği",faculty:"Diş Hekimliği Fakültesi",degree:"Lisans",lang:"Turkish",duration:5,fee:35000,hasDiplomaThesis:false },
  { name:"Diş Hekimliği",faculty:"Diş Hekimliği Fakültesi",degree:"Lisans",lang:"English",duration:5,fee:35000,hasDiplomaThesis:false },
  // ECZACILIK FAKÜLTESİ
  { name:"Eczacılık",faculty:"Eczacılık Fakültesi",degree:"Lisans",lang:"Turkish",duration:5,fee:18000,hasDiplomaThesis:false },
  { name:"Eczacılık",faculty:"Eczacılık Fakültesi",degree:"Lisans",lang:"English",duration:5,fee:18000,hasDiplomaThesis:false },
  // SANAT VE TASARIM FAKÜLTESİ
  { name:"Gastronomi ve Mutfak Sanatları",faculty:"Sanat ve Tasarım Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Gastronomi ve Mutfak Sanatları",faculty:"Sanat ve Tasarım Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"İç Mimarlık",faculty:"Sanat ve Tasarım Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Dijital Oyun Tasarımı",faculty:"Sanat ve Tasarım Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Görsel İletişim Tasarım",faculty:"Sanat ve Tasarım Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Kentsel Tasarım ve Peyzaj Mimarlığı",faculty:"Sanat ve Tasarım Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Radyo, Televizyon ve Sinema",faculty:"Sanat ve Tasarım Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  // MÜHENDİSLİK FAKÜLTESİ
  { name:"Endüstri Mühendisliği",faculty:"Mühendislik Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Bilgisayar Mühendisliği",faculty:"Mühendislik Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  // İKTİSADİ, İDARİ VE SOSYAL BİLİMLERİ FAKÜLTESİ
  { name:"Ekonomi ve Finans",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Uluslararası İlişkiler",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Halkla İlişkiler ve Reklamcılık",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"İşletme",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"İşletme",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Psikoloji",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Psikoloji",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Siyaset Bilimi ve Kamu Yönetimi",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Siyaset Bilimi ve Kamu Yönetimi",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Sosyal Hizmetler",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Uluslararası Ticaret ve Lojistik",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Uluslararası Ticaret ve İşletmecilik",faculty:"İktisadi, İdari ve Sosyal Bilimler Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  // SAĞLIK BİLİMLERİ FAKÜLTESİ
  { name:"Sağlık Yönetimi",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Beslenme ve Diyetetik",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Beslenme ve Diyetetik",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Çocuk Gelişimi",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Fizyoterapi ve Rehabilitasyon",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Fizyoterapi ve Rehabilitasyon",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Hemşirelik",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Hemşirelik",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"English",duration:4,fee:5800,hasDiplomaThesis:false },
  { name:"Ebelik",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  { name:"Dil ve Konuşma Terapisi",faculty:"Sağlık Bilimleri Fakültesi",degree:"Lisans",lang:"Turkish",duration:4,fee:4400,hasDiplomaThesis:false },
  // SAĞLIK HİZMETLERİ MESLEK YÜKSEKOKULU (Ön Lisans)
  { name:"Çocuk Gelişimi",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Ameliyathane Hizmetleri",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Ağız ve Diş Sağlığı",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Fizyoterapi",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"İlk ve Acil Yardım",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Anestezi",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Tıbbi Dokümantasyon ve Sekreterlik",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Tıbbi Görüntüleme Teknikleri",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Eczane Hizmetleri",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Patoloji Laboratuvar Teknikleri",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Tıbbi Laboratuvar Teknikleri",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Diş Protez Teknolojisi",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Yaşlı Bakımı",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Dijital Sağlık Sistemleri Teknikerliği",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Tıbbi Veri İşleme Teknikerliği",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Tele-Sağlık Teknikerliği",faculty:"Sağlık Hizmetleri Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  // MESLEK YÜKSEKOKULU (Ön Lisans)
  { name:"Bilişim Güvenliği Teknolojisi",faculty:"Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Mahkeme Büro Hizmetleri",faculty:"Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Bilgisayar Programcılığı",faculty:"Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Saç Bakımı ve Güzellik Hizmetleri",faculty:"Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"Kozmetik Teknolojisi",faculty:"Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  { name:"E-Ticaret ve Pazarlama",faculty:"Meslek Yüksekokulu",degree:"Ön Lisans",lang:"Turkish",duration:2,fee:3200,hasDiplomaThesis:false },
  // LİSANSÜSTÜ EĞİTİM ENSTİTÜSÜ - Yüksek Lisans
  { name:"İş Sağlığı ve Güvenliği (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:1.5,fee:2500,hasDiplomaThesis:false },
  { name:"Sağlık Yönetimi (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:1.5,fee:2500,hasDiplomaThesis:false },
  { name:"Sağlık Yönetimi (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:3500,hasDiplomaThesis:true },
  { name:"Çocuk Gelişimi (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:3500,hasDiplomaThesis:true },
  { name:"Gastronomi ve Mutfak Sanatları (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:3500,hasDiplomaThesis:true },
  { name:"Gastronomi ve Mutfak Sanatları (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:1.5,fee:2500,hasDiplomaThesis:false },
  { name:"Beslenme ve Diyetetik (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:3500,hasDiplomaThesis:true },
  { name:"Beslenme ve Diyetetik (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:1.5,fee:2500,hasDiplomaThesis:false },
  { name:"Uluslararası İşletmecilik (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:1.5,fee:2500,hasDiplomaThesis:false },
  { name:"İşletme Yönetimi (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:3500,hasDiplomaThesis:true },
  { name:"Siyaset Bilimi ve Uluslararası İlişkiler (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"English",duration:2,fee:3500,hasDiplomaThesis:true },
  { name:"Siyaset Bilimi ve Uluslararası İlişkiler (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"English",duration:1.5,fee:2500,hasDiplomaThesis:false },
  { name:"Uluslararası İşletmecilik ve Ticaret (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"English",duration:1.5,fee:2500,hasDiplomaThesis:false },
  { name:"Uluslararası Ticaret ve Lojistik (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:3500,hasDiplomaThesis:true },
  { name:"Sosyal Hizmetler (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:1.5,fee:2500,hasDiplomaThesis:false },
  { name:"Medya ve Kültürel Çalışmalar (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:1.5,fee:2500,hasDiplomaThesis:false },
  { name:"Medya ve Kültürel Çalışmalar (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:3500,hasDiplomaThesis:true },
  { name:"Halk Sağlığı Hemşireliği (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:3500,hasDiplomaThesis:true },
  { name:"Klinik Psikoloji (Tezsiz)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:1.5,fee:15000,hasDiplomaThesis:false },
  { name:"Klinik Psikoloji (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:15000,hasDiplomaThesis:true },
  { name:"Farmakoloji (Tezli)",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Yüksek Lisans",lang:"Turkish",duration:2,fee:5000,hasDiplomaThesis:true },
  // Doktora
  { name:"Ağız Diş ve Çene Cerrahisi",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Doktora",lang:"Turkish",duration:4,fee:29750,hasDiplomaThesis:true },
  { name:"Restoratif Diş Tedavisi",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Doktora",lang:"Turkish",duration:4,fee:20000,hasDiplomaThesis:true },
  { name:"Ortodonti",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Doktora",lang:"Turkish",duration:4,fee:20000,hasDiplomaThesis:true },
  { name:"Pedodonti",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Doktora",lang:"Turkish",duration:4,fee:20000,hasDiplomaThesis:true },
  { name:"Gastronomi ve Mutfak Sanatları",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Doktora",lang:"Turkish",duration:4,fee:4000,hasDiplomaThesis:true },
  { name:"İşletme",faculty:"Lisansüstü Eğitim Enstitüsü",degree:"Doktora",lang:"Turkish",duration:4,fee:7000,hasDiplomaThesis:true },
]

async function main() {
  const user = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } })
  if (!user) { throw new Error(`User ${ADMIN_EMAIL} not found`) }

  const member = await prisma.workspaceMember.findFirst({ where: { userId: user.id } })
  if (!member) { throw new Error("No workspace found for user") }
  const wId = member.workspaceId
  console.log(`Workspace: ${wId}`)

  // Ensure degree options exist
  const degreeNames = [...new Set(programs.map(p => p.degree))]
  for (const d of degreeNames) {
    await prisma.programDegreeOption.upsert({
      where: { workspaceId_name: { workspaceId: wId, name: d } },
      update: {},
      create: { workspaceId: wId, name: d, order: degreeNames.indexOf(d) },
    })
  }
  console.log(`Degrees ensured: ${degreeNames.join(", ")}`)

  // Check if university already exists
  const existing = await prisma.university.findFirst({
    where: { workspaceId: wId, name: { equals: UNI_NAME, mode: "insensitive" } },
  })
  if (existing) {
    console.log(`University "${UNI_NAME}" already exists (id: ${existing.id}). Skipping.`)
    return
  }

  // Create university
  const uni = await prisma.university.create({
    data: {
      workspaceId: wId, name: UNI_NAME,
      country: "Turkey", city: "İstanbul",
      website: "https://www.kent.edu.tr",
      description: "İstanbul Kent Üniversitesi - 2026-2027 Akademik Yılı Uluslararası Öğrenci Programları",
      isActive: true,
    },
  })
  console.log(`University created: ${uni.id}`)

  // Create faculties
  const facultyNames = [...new Set(programs.map(p => p.faculty))]
  const facultyMap = new Map<string, string>()
  for (const fn of facultyNames) {
    const f = await prisma.faculty.create({
      data: { workspaceId: wId, universityId: uni.id, name: fn },
    })
    facultyMap.set(fn, f.id)
  }
  console.log(`Faculties created: ${facultyNames.length}`)

  // Create programs - handle duplicate name+degree by appending language
  const seen = new Set<string>()
  for (const p of programs) {
    const key = `${p.degree}:${p.name}`
    let programName = p.name
    if (seen.has(key)) {
      programName = `${p.name} (${p.lang === "English" ? "İngilizce" : "Türkçe"})`
    }
    seen.add(key)
    // Check the new key too
    const newKey = `${p.degree}:${programName}`
    
    await prisma.program.create({
      data: {
        workspaceId: wId,
        universityId: uni.id,
        facultyId: facultyMap.get(p.faculty) ?? null,
        name: programName,
        degree: p.degree,
        language: p.lang,
        hasDiplomaThesis: p.hasDiplomaThesis,
        durationYears: p.duration,
        tuitionFee: p.fee,
        currency: "USD",
        isActive: true,
      },
    })
  }
  console.log(`Programs created: ${programs.length}`)
  console.log("Done! University data seeded successfully.")
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
