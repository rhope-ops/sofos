// Generated from worker/src/index.js by scripts/publish_pages.py — do not edit by hand.
/**
 * Sofos same-origin Cloudflare Worker for anonymous aggregate item telemetry.
 * Records daily + bank_version first-try item outcome counters into D1 with
 * zero PII, zero cookies, zero IP/header logging, column isolation (F-09),
 * post-validation burst limiting (F-10), and constant-time bearer auth on /v1/export.
 *
 * Network: Serves HTTP POST /v1/batch and GET /v1/export on https://sofos.pages.dev/v1/*.
 * Writes: Cloudflare D1 tables item_daily_stats and daily_write_budget.
 * Credentials: env.EXPORT_TOKEN bearer secret for GET /v1/export only.
 */

const ITEM_ID_RE = /^[LT][0-9]{5}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const BANK_VERSION_RE = /^[A-Za-z0-9._-]{1,32}$/;
const DEFAULT_BANK_VERSION = 'legacy';
const MODES = new Set(['quiz', 'exam', 'adaptive']);
const PICKS = new Set(['A', 'B', 'C', 'D']);
const EXAM_BANDS = new Set(['hi', 'lo', 'mid']);
const MAX_EVENTS = 90;
const MAX_BODY_BYTES = 32768;
const DEFAULT_ORIGIN = 'https://sofos.pages.dev';
const DEFAULT_BURST_MAX_PER_MIN = 60;
const BURST_WINDOW_MS = 60000;
const DEFAULT_DAILY_WRITE_CAP = 50000;
const DEFAULT_EXPORT_LIMIT = 5000;
const MAX_EXPORT_LIMIT = 10000;

// Replaced by scripts/publish_pages.py with new Set([...]) of valid manifest item IDs at publish time.
const BUNDLED_MANIFEST_IDS = new Set([
  "L04002", "L04003", "L04004", "L04005", "L04006", "L04007", "L04008", "L04009", "L04012", "L04013",
  "L04014", "L04015", "L04016", "L04017", "L04018", "L04019", "L04020", "L04021", "L04024", "L04025",
  "L04026", "L04027", "L04028", "L04029", "L04030", "L04031", "L04032", "L04033", "L04034", "L04035",
  "L04036", "L04038", "L04040", "L04041", "L04043", "L04044", "L04045", "L04046", "L04047", "L04048",
  "L04049", "L04050", "L04052", "L04053", "L04055", "L04056", "L04057", "L04058", "L04059", "L04060",
  "L04061", "L04062", "L04063", "L04064", "L04065", "L04068", "L04070", "L04071", "L04072", "L04074",
  "L04075", "L04076", "L04077", "L04079", "L04080", "L04081", "L04082", "L04083", "L04084", "L04085",
  "L04086", "L04087", "L04088", "L04089", "L04090", "L04092", "L04093", "L04095", "L04096", "L04097",
  "L04101", "L04102", "L04103", "L04104", "L04105", "L04106", "L04107", "L04108", "L04109", "L04110",
  "L04112", "L04113", "L04114", "L04115", "L04116", "L04117", "L04118", "L04119", "L04120", "L04121",
  "L04122", "L04123", "L04124", "L04125", "L04126", "L04127", "L04128", "L04129", "L04130", "L04132",
  "L04133", "L04134", "L04135", "L04136", "L04137", "L04138", "L04139", "L04140", "L04141", "L04142",
  "L04144", "L04146", "L04147", "L04150", "L04151", "L04152", "L04154", "L04155", "L04156", "L04157",
  "L04158", "L04160", "L04163", "L04164", "L04165", "L04166", "L04167", "L04168", "L04169", "L04171",
  "L04172", "L04173", "L04174", "L04175", "L04176", "L04178", "L04179", "L04180", "L04182", "L04183",
  "L04185", "L04186", "L04187", "L04188", "L04189", "L04192", "L04194", "L04195", "L04196", "L04198",
  "L04199", "L04200", "L04201", "L04202", "L04205", "L04206", "L04207", "L04208", "L04214", "L04217",
  "L04218", "L04220", "L04221", "L04222", "L04223", "L04226", "L04227", "L04228", "L04229", "L04230",
  "L04231", "L04232", "L04233", "L04234", "L04235", "L04236", "L04237", "L04238", "L04239", "L04241",
  "L04243", "L04244", "L04246", "L04247", "L04248", "L04249", "L04250", "L04251", "L04252", "L04253",
  "L04254", "L04255", "L04256", "L04257", "L04258", "L04259", "L04260", "L04261", "L04262", "L04263",
  "L04264", "L04266", "L04267", "L04268", "L04269", "L04270", "L04271", "L04272", "L04274", "L04275",
  "L04276", "L04277", "L04278", "L04279", "L04280", "L04281", "L04282", "L04283", "L04284", "L04286",
  "L04289", "L04290", "L04291", "L04295", "L04296", "L04297", "L04298", "L04299", "L04300", "L04302",
  "L04303", "L04304", "L04305", "L04306", "L04307", "L04308", "L04309", "L04311", "L04312", "L04313",
  "L04314", "L04315", "L04316", "L04317", "L04318", "L04319", "L04321", "L04323", "L04325", "L04327",
  "L04330", "L10001", "L10002", "L10003", "L10004", "L10005", "L10006", "L10007", "L10008", "L10009",
  "L10010", "L10011", "L10012", "L10013", "L10014", "L10015", "L10016", "L10018", "L10019", "L10020",
  "L10021", "L10022", "L10023", "L10024", "L10025", "L10026", "L10027", "L10028", "L10030", "L10031",
  "L10032", "L10034", "L10035", "L10036", "L10038", "L10039", "L10040", "L10043", "L10044", "L10045",
  "L10046", "L10047", "L10048", "L10049", "L10050", "L10051", "L10052", "L10053", "L10054", "L10055",
  "L10056", "L10057", "L10058", "L10059", "L10060", "L10061", "L10065", "L10066", "L10068", "L10069",
  "L10070", "L10071", "L10072", "L10073", "L10074", "L10075", "L10077", "L10078", "L10079", "L10080",
  "L10081", "L10082", "L10083", "L10084", "L10085", "L10086", "L10087", "L10088", "L10089", "L10090",
  "L10091", "L10092", "L10093", "L10094", "L10096", "L10097", "L10098", "L10099", "L10101", "L10102",
  "L10103", "L10104", "L10106", "L10107", "L10108", "L10109", "L10110", "L10113", "L10114", "L10115",
  "L10116", "L10117", "L10118", "L10119", "L10120", "L10121", "L10122", "L10123", "L10124", "L10125",
  "L10126", "L10127", "L10128", "L10130", "L10132", "L10133", "L10134", "L10135", "L10136", "L10137",
  "L10138", "L10139", "L10140", "L10142", "L10144", "L10146", "L10147", "L10148", "L10149", "L10150",
  "L10151", "L10152", "L20002", "L20003", "L20004", "L20005", "L20008", "L20009", "L20010", "L20012",
  "L20013", "L20014", "L20015", "L20016", "L20017", "L20018", "L20019", "L20021", "L20022", "L20023",
  "L20024", "L20025", "L20026", "L20027", "L20028", "L20029", "L20030", "L20031", "L20032", "L20033",
  "L20034", "L20035", "L20038", "L20039", "L20040", "L20041", "L20042", "L20043", "L20044", "L20045",
  "L20047", "L20049", "L20050", "L20051", "L20053", "L20055", "L20056", "L20057", "L20058", "L20060",
  "L20061", "L20062", "L20063", "L20064", "L20065", "L20066", "L20067", "L20068", "L20070", "L20071",
  "L20072", "L20073", "L20074", "L20075", "L20076", "L20077", "L20078", "L20079", "L20080", "L20081",
  "L20082", "L20083", "L20085", "L20086", "L20087", "L20088", "L20089", "L20090", "L20091", "L20092",
  "L20093", "L20094", "L20095", "L20096", "L20097", "L20098", "L20100", "L20101", "L20102", "L20103",
  "L20104", "L20105", "L20106", "L20107", "L20112", "L20113", "L20114", "L20115", "L20116", "L20117",
  "L20118", "L20119", "L20120", "L20121", "L20122", "L20124", "L20129", "L20130", "L20131", "L20132",
  "L20133", "L20135", "L20136", "L20137", "L20138", "L20139", "L20140", "L20141", "L20142", "L20143",
  "L20144", "L20145", "L20146", "L20147", "L20148", "L20149", "L20150", "L20151", "L20152", "L20153",
  "L20154", "L20155", "L20156", "L20157", "L20158", "L20159", "L20160", "L20161", "L20162", "L20163",
  "L20165", "L20166", "L20167", "L20168", "L20169", "L20171", "L20172", "L20173", "L20174", "L20175",
  "L20176", "L20177", "L20178", "L20181", "L20182", "L20183", "L20184", "L20185", "L20187", "L20188",
  "L20190", "L20191", "L20192", "L20194", "L20195", "L20196", "L20197", "L20198", "L20199", "L20200",
  "L20202", "L20203", "L20204", "L20205", "L20207", "L20208", "L20210", "L20211", "L20212", "L20213",
  "L20214", "L20215", "L20216", "L20217", "L20219", "L20220", "L20221", "L20222", "L20223", "L20224",
  "L20225", "L20226", "L20227", "L20229", "L20231", "L20232", "L20233", "L20234", "L20235", "L20236",
  "L20237", "L20239", "L20240", "L20241", "L20242", "L20243", "L20244", "L20245", "L20246", "L20247",
  "L20248", "L20249", "L20250", "L20251", "L20252", "L20254", "L20255", "L20256", "L20258", "L20260",
  "L20263", "L20266", "L20267", "L20268", "L20269", "L20270", "L20271", "L20272", "L20273", "L20274",
  "L20275", "L20276", "L20278", "L20279", "L20280", "L20281", "L20282", "L20285", "L20286", "L20287",
  "L20288", "L20290", "L20291", "L20292", "L20293", "L20295", "L20297", "L20298", "L20299", "L20300",
  "L20301", "L20302", "L20303", "L20304", "L20305", "L20306", "L20307", "L20308", "L20309", "L20311",
  "L20312", "L20313", "L20314", "L20316", "L20317", "L20318", "L20319", "L20321", "L20322", "L20323",
  "L20324", "L20325", "L20326", "L20327", "L20328", "L20329", "L20330", "L20331", "L20332", "L20333",
  "L20334", "L20335", "L20336", "L20338", "L20339", "L20340", "L20341", "L20342", "L20343", "L20344",
  "L20345", "L20346", "L20347", "L20348", "L20349", "L20350", "L20351", "L20354", "L30001", "L30002",
  "L30003", "L30004", "L30005", "L30006", "L30007", "L30008", "L30010", "L30011", "L30012", "L30013",
  "L30014", "L30015", "L30019", "L30020", "L30021", "L30022", "L30023", "L30024", "L30025", "L30026",
  "L30027", "L30028", "L30029", "L30030", "L30031", "L30032", "L30034", "L30035", "L30036", "L30037",
  "L30038", "L30039", "L30040", "L30041", "L30042", "L30043", "L30044", "L30046", "L30047", "L30048",
  "L30049", "L30050", "L30051", "L30052", "L30054", "L30055", "L30056", "L30057", "L30058", "L30059",
  "L30060", "L30061", "L30062", "L30064", "L30065", "L30066", "L30067", "L30068", "L30069", "L30070",
  "L30071", "L30072", "L30073", "L30074", "L30075", "L30076", "L30077", "L30078", "L30079", "L30080",
  "L30081", "L30082", "L30083", "L30084", "L30085", "L30086", "L30087", "L30088", "L30089", "L30090",
  "L30091", "L30092", "L30093", "L30094", "L30095", "L30096", "L30097", "L30098", "L30099", "L30100",
  "L30101", "L30102", "L30103", "L30104", "L30105", "L30106", "L30107", "L30109", "L30111", "L30112",
  "L30113", "L30114", "L30116", "L30117", "L30118", "L30119", "L30120", "L30121", "L30122", "L30123",
  "L30124", "L30125", "L30126", "L30127", "L30128", "L30129", "L30130", "L30131", "L30132", "L30133",
  "L30134", "L30135", "L30136", "L30137", "L30138", "L30139", "L30140", "L30141", "L30142", "L30143",
  "L30144", "L30145", "L30146", "L30147", "L30148", "L30149", "L30150", "L30151", "L30152", "L30153",
  "L30154", "L30156", "L30158", "L30159", "L30160", "L30161", "L30162", "L30163", "L30164", "L30165",
  "L30166", "L30167", "L30168", "L30169", "L30170", "L30171", "L30173", "L30174", "L30175", "L30176",
  "L30177", "L30178", "L30201", "L30202", "L30203", "L30204", "L30205", "L30206", "L30207", "L30208",
  "L30209", "L30210", "L30211", "L30212", "L30213", "L30214", "L30215", "L30216", "L30217", "L30218",
  "L30220", "L30221", "L30222", "L51001", "L51002", "L51003", "L51004", "L51005", "L51006", "L51007",
  "L51008", "L51010", "L51011", "L51013", "L51014", "L51015", "L51018", "L51019", "L51020", "L51021",
  "L51022", "L51023", "L51025", "L51026", "L51028", "L51030", "L51031", "L51033", "L51034", "L51035",
  "L51036", "L51037", "L51038", "L51039", "L51040", "L51042", "L51043", "L52002", "L52004", "L52005",
  "L52006", "L52007", "L52009", "L52010", "L52011", "L52013", "L52014", "L52015", "L52016", "L52017",
  "L52018", "L52020", "L52021", "L52022", "L52024", "L52025", "L52027", "L52029", "L52030", "L52031",
  "L52033", "L52038", "L52039", "L52040", "L52041", "L52042", "L52043", "L52044", "L52046", "L52047",
  "L53001", "L53002", "L53003", "L53004", "L53006", "L53007", "L53008", "L53009", "L53010", "L53011",
  "L53012", "L53013", "L53014", "L53018", "L53021", "L53023", "L53025", "L53026", "L53027", "L53029",
  "L53030", "L53031", "L53032", "L53033", "L53034", "L53035", "L54001", "L54002", "L54003", "L54004",
  "L54005", "L54008", "L54009", "L54011", "L54014", "L54016", "L54017", "L54018", "L54019", "L54022",
  "L54024", "L54025", "L54027", "L54028", "L54029", "L54030", "L54031", "L54032", "L54033", "L55001",
  "L55002", "L55003", "L55004", "L55005", "L55006", "L55007", "L55008", "L55010", "L55011", "L55012",
  "L55013", "L55014", "L55015", "L55016", "L55017", "L55018", "L55019", "L55020", "L55021", "L55022",
  "L55023", "L55024", "L55025", "L55026", "L55027", "L55028", "L55029", "L55030", "L55031", "L55032",
  "L55033", "L55034", "L55035", "L55036", "L55037", "L55039", "L55040", "L55041", "L55042", "L55043",
  "L56001", "L56003", "L56005", "L56007", "L56008", "L56009", "L56010", "L56011", "L56013", "L56014",
  "L56019", "L56021", "L56022", "L56024", "L56025", "L56026", "L56027", "L56028", "L56029", "L56032",
  "L56033", "L56034", "L56036", "L56038", "L56039", "L56040", "T10001", "T10002", "T10003", "T10004",
  "T10005", "T10006", "T10007", "T10008", "T10009", "T10010", "T10012", "T10013", "T10014", "T10016",
  "T10017", "T10018", "T10019", "T10020", "T10021", "T10022", "T10025", "T10026", "T10027", "T10028",
  "T10029", "T10030", "T10031", "T10032", "T10033", "T10034", "T10035", "T10036", "T10037", "T10038",
  "T10039", "T10040", "T10041", "T10042", "T10043", "T10045", "T10047", "T10048", "T10049", "T10050",
  "T10052", "T10053", "T10054", "T10055", "T10056", "T10057", "T10058", "T10059", "T10060", "T10061",
  "T10062", "T10063", "T10064", "T10065", "T10066", "T10067", "T10069", "T10070", "T10072", "T10073",
  "T10074", "T10075", "T10076", "T10078", "T10082", "T10083", "T10084", "T10085", "T10086", "T10087",
  "T20001", "T20002", "T20003", "T20004", "T20005", "T20006", "T20007", "T20008", "T20009", "T20010",
  "T20011", "T20012", "T20013", "T20014", "T20016", "T20017", "T20018", "T20019", "T20020", "T20021",
  "T20022", "T20023", "T20024", "T20025", "T20026", "T20027", "T20028", "T20029", "T20030", "T20033",
  "T20034", "T20035", "T20037", "T20039", "T20041", "T20042", "T20044", "T20045", "T20046", "T20047",
  "T20048", "T20049", "T20050", "T20051", "T20052", "T20053", "T20054", "T20055", "T20056", "T20057",
  "T20058", "T20059", "T20060", "T20061", "T20062", "T20063", "T20064", "T20065", "T20066", "T20067",
  "T20068", "T20069", "T20070", "T20071", "T20073", "T20074", "T20075", "T20076", "T20077", "T20078",
  "T20079", "T20080", "T20101", "T20103", "T20104", "T20105", "T20106", "T20107", "T20108", "T20110",
  "T20111", "T20113", "T20114", "T20115", "T20117", "T20118", "T20119", "T20121", "T20122", "T20123",
  "T20124", "T20125", "T20127", "T20128", "T20129", "T20130", "T20132", "T20133", "T20135", "T20136",
  "T20137", "T20138", "T20139", "T20140", "T20150", "T20151", "T20152", "T20153", "T20154", "T20155",
  "T20156", "T20157", "T30001", "T30002", "T30004", "T30005", "T30006", "T30007", "T30008", "T30009",
  "T30010", "T30011", "T30012", "T30013", "T30014", "T30015", "T30016", "T30017", "T30018", "T30019",
  "T30020", "T30021", "T30022", "T30024", "T30025", "T30026", "T30027", "T30028", "T30029", "T30030",
  "T30031", "T30032", "T30033", "T30034", "T30036", "T30037", "T30038", "T30039", "T30040", "T30041",
  "T30042", "T30043", "T30044", "T30045", "T30046", "T30047", "T30048", "T30049", "T30050", "T30051",
  "T30052", "T30054", "T30055", "T30056", "T30057", "T30058", "T30059", "T30060", "T30061", "T30062",
  "T30065", "T30066", "T30067", "T30068", "T30069", "T30070", "T30072", "T30073", "T30074", "T30075",
  "T30076", "T30077", "T30078", "T30079", "T30080", "T40002", "T40004", "T40006", "T40007", "T40008",
  "T40009", "T40010", "T40011", "T40012", "T40013", "T40014", "T40015", "T40016", "T40017", "T40018",
  "T40019", "T40020", "T40021", "T40022", "T40023", "T40024", "T40026", "T40027", "T40028", "T40030",
  "T40031", "T40032", "T40034", "T40035", "T40037", "T40038", "T40039", "T40040", "T40041", "T40042",
  "T40045", "T40046", "T40047", "T40048", "T40049", "T40050", "T40051", "T40052", "T40053", "T40054",
  "T40055", "T40056", "T40057", "T40058", "T40059", "T40060", "T40063", "T40069", "T40071", "T40073",
  "T40074", "T40075", "T40076", "T40077", "T40078", "T40079", "T40080", "T40081", "T40082", "T40083",
  "T40084", "T40085", "T40087", "T40088", "T40089", "T40090", "T40091", "T40092", "T40094", "T40096",
  "T40097", "T40098", "T40102", "T40103", "T40104", "T40105", "T40106", "T40109", "T40110", "T40111",
  "T40112", "T40113", "T40114", "T40115", "T40116", "T40117", "T40118", "T40119", "T40120", "T40121",
  "T40122", "T40123", "T40124", "T40125", "T40126", "T40127", "T40129", "T40130", "T40137", "T40139",
  "T40141", "T40142", "T40144", "T40145", "T40146", "T40147", "T40148", "T40149", "T40150", "T40151",
  "T40152", "T40153", "T40154", "T40155", "T40156", "T40157", "T40158", "T51001", "T51002", "T51006",
  "T51007", "T51008", "T51009", "T51011", "T51014", "T51016", "T51017", "T51018", "T51019", "T52001",
  "T52002", "T52003", "T52005", "T52007", "T52008", "T52009", "T52010", "T52011", "T52012", "T52013",
  "T52015", "T52016", "T52017", "T53002", "T53003", "T53004", "T53005", "T53007", "T53008", "T53009",
  "T53010", "T53012", "T53014", "T53015", "T53016", "T54001", "T54002", "T54003", "T54004", "T54005",
  "T54006", "T54007", "T54008", "T54009", "T54010", "T54011", "T54012", "T55001", "T55003", "T55004",
  "T55005", "T55006", "T55007", "T55008", "T55009", "T55010", "T55011", "T55012", "T55013", "T56001",
  "T56002", "T56003", "T56004", "T56006", "T56010", "T56011", "T56012", "T56013", "T56014", "T56018",
  "T56019", "T56021", "T56022", "T56023", "T56024",
]);

let burstTimestamps = [];

// Self-healing DDL when daily_write_budget was not yet created on an older D1 database.
const BUDGET_CREATE_SQL = `
CREATE TABLE IF NOT EXISTS daily_write_budget (
  day_utc TEXT PRIMARY KEY,
  writes INTEGER NOT NULL DEFAULT 0
)
`.trim();

const BUDGET_ENSURE_SQL = `
INSERT OR IGNORE INTO daily_write_budget (day_utc, writes) VALUES (?, 0)
`.trim();

const BUDGET_RESERVE_SQL = `
UPDATE daily_write_budget
SET writes = writes + ?
WHERE day_utc = ? AND writes + ? <= ?
`.trim();

// Gives back a reservation when the upsert batch fails, so failed writes do not use up the daily cap.
const BUDGET_REFUND_SQL = `
UPDATE daily_write_budget
SET writes = MAX(writes - ?, 0)
WHERE day_utc = ?
`.trim();

const UPSERT_SQL = `
INSERT INTO item_daily_stats (
  day_utc, bank_version, item_id,
  quiz_n, quiz_score_bp, quiz_assisted_n,
  exam_n, exam_score_bp,
  exam_hi_n, exam_hi_score_bp, exam_lo_n, exam_lo_score_bp,
  cat_n, cat_score_bp,
  pick_a, pick_b, pick_c, pick_d,
  part_miss_0, part_miss_1, part_miss_2, part_miss_3, part_miss_4, part_miss_5,
  tb_0, tb_1, tb_2, tb_3
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(day_utc, bank_version, item_id) DO UPDATE SET
  quiz_n = quiz_n + excluded.quiz_n,
  quiz_score_bp = quiz_score_bp + excluded.quiz_score_bp,
  quiz_assisted_n = quiz_assisted_n + excluded.quiz_assisted_n,
  exam_n = exam_n + excluded.exam_n,
  exam_score_bp = exam_score_bp + excluded.exam_score_bp,
  exam_hi_n = exam_hi_n + excluded.exam_hi_n,
  exam_hi_score_bp = exam_hi_score_bp + excluded.exam_hi_score_bp,
  exam_lo_n = exam_lo_n + excluded.exam_lo_n,
  exam_lo_score_bp = exam_lo_score_bp + excluded.exam_lo_score_bp,
  cat_n = cat_n + excluded.cat_n,
  cat_score_bp = cat_score_bp + excluded.cat_score_bp,
  pick_a = pick_a + excluded.pick_a,
  pick_b = pick_b + excluded.pick_b,
  pick_c = pick_c + excluded.pick_c,
  pick_d = pick_d + excluded.pick_d,
  part_miss_0 = part_miss_0 + excluded.part_miss_0,
  part_miss_1 = part_miss_1 + excluded.part_miss_1,
  part_miss_2 = part_miss_2 + excluded.part_miss_2,
  part_miss_3 = part_miss_3 + excluded.part_miss_3,
  part_miss_4 = part_miss_4 + excluded.part_miss_4,
  part_miss_5 = part_miss_5 + excluded.part_miss_5,
  tb_0 = tb_0 + excluded.tb_0,
  tb_1 = tb_1 + excluded.tb_1,
  tb_2 = tb_2 + excluded.tb_2,
  tb_3 = tb_3 + excluded.tb_3
`.trim();

/** Create a JSON HTTP response with no-store cache headers and optional extra headers. */
function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

/** Check whether an origin header is present and matches an allowed production or local dev origin. */
export function isAllowedOrigin(request, env) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const raw = (env && env.ALLOWED_ORIGINS) || DEFAULT_ORIGIN;
  const allowed = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed.includes(origin)) return true;
  const allowLocal = env && String(env.ALLOW_LOCALHOST || '') === '1';
  if (allowLocal && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return true;
  }
  return false;
}

/** Parse MANIFEST_IDS env binding or bundled publish allowlist into a Set of allowed item IDs. */
export function parseAllowlist(env) {
  const raw = env && env.MANIFEST_IDS;
  if (raw) {
    if (raw instanceof Set) return raw.size > 0 ? raw : null;
    if (Array.isArray(raw)) return raw.length > 0 ? new Set(raw) : null;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      const items = trimmed.startsWith('[') ? JSON.parse(trimmed) : trimmed.split(/[\s,]+/).filter(Boolean);
      return items.length > 0 ? new Set(items) : null;
    }
    return null;
  }
  if (BUNDLED_MANIFEST_IDS instanceof Set && BUNDLED_MANIFEST_IDS.size > 0) {
    return BUNDLED_MANIFEST_IDS;
  }
  return null;
}

/** Reset the in-memory isolate burst window (used by unit tests). */
export function resetBurstLimiter() {
  burstTimestamps = [];
}

/** Enforce a per-isolate sliding-window burst limit using timestamps only (zero IP/header data). */
export function checkBurstLimit(env, nowMs = Date.now()) {
  const rawLimit = env && env.BURST_MAX_PER_MIN !== undefined
    ? Number(env.BURST_MAX_PER_MIN)
    : DEFAULT_BURST_MAX_PER_MIN;
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : DEFAULT_BURST_MAX_PER_MIN;
  const cutoff = nowMs - BURST_WINDOW_MS;
  burstTimestamps = burstTimestamps.filter((ts) => ts > cutoff);
  if (burstTimestamps.length >= limit) {
    return false;
  }
  burstTimestamps.push(nowMs);
  return true;
}

/** Resolve the daily D1 row write cap from env or default 50,000 rows/UTC day. */
function resolveDailyWriteCap(env) {
  const raw = env && env.DAILY_WRITE_CAP !== undefined ? Number(env.DAILY_WRITE_CAP) : DEFAULT_DAILY_WRITE_CAP;
  return Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_DAILY_WRITE_CAP;
}

/** Atomically reserve writeCost D1 row writes for dayUtc in daily_write_budget, auto-creating table if missing. */
async function reserveDailyBudget(env, dayUtc, writeCost) {
  const cap = resolveDailyWriteCap(env);
  const ensureStmt = env.DB.prepare(BUDGET_ENSURE_SQL).bind(dayUtc);
  const reserveStmt = env.DB.prepare(BUDGET_RESERVE_SQL).bind(writeCost, dayUtc, writeCost, cap);
  let results;
  try {
    results = await env.DB.batch([ensureStmt, reserveStmt]);
  } catch {
    try {
      await env.DB.prepare(BUDGET_CREATE_SQL).run();
      results = await env.DB.batch([ensureStmt, reserveStmt]);
    } catch {
      return 'unavailable';
    }
  }
  const changes = Number(results && results[1] && results[1].meta && results[1].meta.changes);
  return changes === 1 ? 'ok' : 'exceeded';
}

/** Constant-time string comparison for bearer tokens. */
export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ba.length, bb.length, 1);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < maxLen; i += 1) {
    const va = i < ba.length ? ba[i] : 0;
    const vb = i < bb.length ? bb[i] : 0;
    diff |= va ^ vb;
  }
  return diff === 0 && ba.length > 0;
}

/** Validate a single telemetry event object (including semantic consistency) and update seen IDs. */
export function validateEvent(ev, seen, allowlist, mode = null) {
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return 'invalid event object';
  if (typeof ev.id !== 'string' || !ITEM_ID_RE.test(ev.id)) return 'invalid item id';
  if (allowlist && !allowlist.has(ev.id)) return 'unknown item id';
  if (mode === 'adaptive' && ev.id.startsWith('L')) return 'learning item not allowed in adaptive';
  if (seen.has(ev.id)) return 'duplicate item id in batch';
  seen.add(ev.id);
  if (!Number.isInteger(ev.score_bp) || ev.score_bp < 0 || ev.score_bp > 10000) {
    return 'invalid score_bp';
  }
  if (typeof ev.assisted !== 'boolean') return 'invalid assisted flag';
  if (mode && mode !== 'quiz' && ev.assisted === true) {
    return 'assisted only allowed in quiz mode';
  }
  if (ev.pick !== null && (typeof ev.pick !== 'string' || !PICKS.has(ev.pick))) {
    return 'invalid pick';
  }
  if (!Number.isInteger(ev.miss_mask) || ev.miss_mask < 0 || ev.miss_mask > 63) {
    return 'invalid miss_mask';
  }
  if (ev.pick !== null && ev.miss_mask !== 0) return 'contradictory pick and miss_mask';
  if (ev.pick !== null && ev.score_bp !== 0 && ev.score_bp !== 10000) {
    return 'invalid single-choice score_bp';
  }
  if (!Number.isInteger(ev.tb) || ev.tb < 0 || ev.tb > 3) return 'invalid tb';
  return null;
}

/** Validate the full POST /v1/batch JSON payload including optional bank_version and exam_band. */
export function validatePayload(payload, allowlist) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return 'invalid payload';
  }
  if (payload.v !== 1) return 'unsupported version';
  if (typeof payload.mode !== 'string' || !MODES.has(payload.mode)) {
    return 'invalid mode';
  }
  if (payload.bank_version !== undefined && payload.bank_version !== null) {
    if (typeof payload.bank_version !== 'string' || !BANK_VERSION_RE.test(payload.bank_version)) {
      return 'invalid bank_version';
    }
  }
  if (payload.exam_band !== undefined && payload.exam_band !== null) {
    if (payload.mode !== 'exam') return 'exam_band only allowed in exam mode';
    if (typeof payload.exam_band !== 'string' || !EXAM_BANDS.has(payload.exam_band)) {
      return 'invalid exam_band';
    }
  }
  if (!Array.isArray(payload.events)) return 'events must be an array';
  if (payload.events.length < 1 || payload.events.length > MAX_EVENTS) {
    return 'events length out of range';
  }
  const seen = new Set();
  for (const ev of payload.events) {
    const err = validateEvent(ev, seen, allowlist, payload.mode);
    if (err) return err;
  }
  return null;
}

/** Convert one validated event into its ordered D1 upsert bind parameter array with column isolation. */
export function eventToBindValues(dayUtc, mode, ev, bankVersion = DEFAULT_BANK_VERSION, examBand = null) {
  const version = typeof bankVersion === 'string' && BANK_VERSION_RE.test(bankVersion)
    ? bankVersion
    : DEFAULT_BANK_VERSION;
  const quizN = mode === 'quiz' && !ev.assisted ? 1 : 0;
  const quizBp = quizN ? ev.score_bp : 0;
  const quizAssistedN = mode === 'quiz' && ev.assisted ? 1 : 0;
  const examN = mode === 'exam' ? 1 : 0;
  const examBp = examN ? ev.score_bp : 0;
  const examHiN = mode === 'exam' && examBand === 'hi' ? 1 : 0;
  const examHiBp = examHiN ? ev.score_bp : 0;
  const examLoN = mode === 'exam' && examBand === 'lo' ? 1 : 0;
  const examLoBp = examLoN ? ev.score_bp : 0;
  const catN = mode === 'adaptive' ? 1 : 0;
  const catBp = catN ? ev.score_bp : 0;
  // F-09 column isolation: only primary unassisted L*-in-quiz and T*-in-exam write pick/part_miss/tb.
  const primaryCal = (mode === 'quiz' && !ev.assisted && ev.id.startsWith('L'))
    || (mode === 'exam' && ev.id.startsWith('T'));
  const pickA = primaryCal && ev.pick === 'A' ? 1 : 0;
  const pickB = primaryCal && ev.pick === 'B' ? 1 : 0;
  const pickC = primaryCal && ev.pick === 'C' ? 1 : 0;
  const pickD = primaryCal && ev.pick === 'D' ? 1 : 0;
  const pm = [0, 1, 2, 3, 4, 5].map((b) => (primaryCal ? (ev.miss_mask >> b) & 1 : 0));
  const tb = [0, 1, 2, 3].map((t) => (primaryCal && ev.tb === t ? 1 : 0));
  return [
    dayUtc, version, ev.id,
    quizN, quizBp, quizAssistedN,
    examN, examBp, examHiN, examHiBp, examLoN, examLoBp,
    catN, catBp,
    pickA, pickB, pickC, pickD,
    ...pm, ...tb,
  ];
}

/** Check whether the request Content-Type is text/plain or application/json. */
function hasAllowedContentType(request) {
  const raw = (request.headers.get('content-type') || '').toLowerCase();
  const base = raw.split(';')[0].trim();
  return base === 'text/plain' || base === 'application/json';
}

/** Return true only when live /v1/batch D1 writes are explicitly enabled via env flag. */
export function isBatchEnabled(env) {
  return Boolean(env && String(env.TELEMETRY_BATCH_ENABLED || '') === '1');
}

/** Check whether the D1 database binding is present and usable. */
function hasDatabaseBinding(env) {
  return Boolean(env && env.DB && typeof env.DB.prepare === 'function' && typeof env.DB.batch === 'function');
}

/** Enforce body size limit, parse JSON, and validate a POST /v1/batch request body. */
async function readAndValidateBatch(request, allowlist) {
  const declaredLen = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLen) && declaredLen > MAX_BODY_BYTES) {
    return { errorResponse: jsonResponse({ error: 'payload too large' }, 413) };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return { errorResponse: jsonResponse({ error: 'payload too large' }, 413) };
  }
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return { errorResponse: jsonResponse({ error: 'malformed json' }, 400) };
  }
  const err = validatePayload(payload, allowlist);
  if (err) {
    return { errorResponse: jsonResponse({ error: err }, 400) };
  }
  return { payload };
}

/** Handle POST /v1/batch with Origin, pause flag, DB, allowlist, validation, burst throttle, and D1 upserts. */
async function handleBatch(request, env) {
  if (!isAllowedOrigin(request, env)) return jsonResponse({ error: 'forbidden origin' }, 403);
  if (!isBatchEnabled(env)) {
    return jsonResponse({ status: 'paused', message: 'telemetry writes disabled' }, 503);
  }
  if (!hasDatabaseBinding(env)) {
    return jsonResponse({ error: 'database unavailable' }, 503);
  }
  if (!hasAllowedContentType(request)) return jsonResponse({ error: 'unsupported media type' }, 415);
  let allowlist;
  try {
    allowlist = parseAllowlist(env);
  } catch {
    return jsonResponse({ error: 'item allowlist unavailable' }, 503);
  }
  if (!allowlist || allowlist.size === 0) {
    return jsonResponse({ error: 'item allowlist unavailable' }, 503);
  }
  const { payload, errorResponse } = await readAndValidateBatch(request, allowlist);
  if (errorResponse) return errorResponse;
  // F-10: charge per-isolate burst budget only after payload parses and validates.
  if (!checkBurstLimit(env)) {
    return jsonResponse({ error: 'rate limit exceeded' }, 429, { 'retry-after': '60' });
  }
  const dayUtc = new Date().toISOString().slice(0, 10);
  const writeCost = payload.events.length + 1;
  const budgetState = await reserveDailyBudget(env, dayUtc, writeCost);
  if (budgetState === 'unavailable') {
    return jsonResponse({ error: 'budget table unavailable' }, 503);
  }
  if (budgetState === 'exceeded') {
    return jsonResponse({ error: 'daily write cap reached' }, 429, { 'retry-after': '3600' });
  }
  const bankVersion = payload.bank_version || DEFAULT_BANK_VERSION;
  const examBand = payload.mode === 'exam' ? (payload.exam_band ?? null) : null;
  const stmts = payload.events.map((ev) =>
    env.DB.prepare(UPSERT_SQL).bind(...eventToBindValues(dayUtc, payload.mode, ev, bankVersion, examBand)),
  );
  try {
    await env.DB.batch(stmts);
  } catch {
    try {
      await env.DB.batch([env.DB.prepare(BUDGET_REFUND_SQL).bind(writeCost, dayUtc)]);
    } catch {
      // The reservation stays; the 503 below still reports the failed write.
    }
    return jsonResponse({ error: 'database write failed' }, 503);
  }
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

/** Parse optional non-negative integer query param with bounds. */
function parseBoundedInt(raw, fallback, min, max) {
  if (raw === null || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < min || num > max) return null;
  return num;
}

/** Build the prepared D1 SELECT statement for GET /v1/export with optional since and bank_version filters. */
function buildExportStatement(db, since, bankVersion, fetchLimit, offset) {
  const clauses = [];
  const params = [];
  if (since) {
    clauses.push('day_utc >= ?');
    params.push(since);
  }
  if (bankVersion) {
    clauses.push('bank_version = ?');
    params.push(bankVersion);
  }
  const where = clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
  const sql = `SELECT * FROM item_daily_stats${where} ORDER BY day_utc ASC, bank_version ASC, item_id ASC LIMIT ? OFFSET ?`;
  return db.prepare(sql).bind(...params, fetchLimit, offset);
}

/** Handle GET /v1/export with constant-time bearer auth, DB guard, ?since/?bank_version filters, and pagination. */
async function handleExport(request, env) {
  const expected = env && typeof env.EXPORT_TOKEN === 'string' ? env.EXPORT_TOKEN : '';
  const auth = request.headers.get('authorization') || '';
  const prefix = 'Bearer ';
  const provided = auth.startsWith(prefix) ? auth.slice(prefix.length) : '';
  if (!expected || !timingSafeEqualStr(provided, expected)) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }
  if (!env || !env.DB || typeof env.DB.prepare !== 'function') {
    return jsonResponse({ error: 'database unavailable' }, 503);
  }
  const url = new URL(request.url);
  const since = url.searchParams.get('since');
  if (since !== null && !DAY_RE.test(since)) {
    return jsonResponse({ error: 'invalid since date' }, 400);
  }
  const bankVersion = url.searchParams.get('bank_version');
  if (bankVersion !== null && !BANK_VERSION_RE.test(bankVersion)) {
    return jsonResponse({ error: 'invalid bank_version' }, 400);
  }
  const limit = parseBoundedInt(url.searchParams.get('limit'), DEFAULT_EXPORT_LIMIT, 1, MAX_EXPORT_LIMIT);
  const offset = parseBoundedInt(url.searchParams.get('offset'), 0, 0, 10000000);
  if (limit === null || offset === null) {
    return jsonResponse({ error: 'invalid pagination parameters' }, 400);
  }
  const stmt = buildExportStatement(env.DB, since, bankVersion, limit + 1, offset);
  let result;
  try {
    result = await stmt.all();
  } catch {
    return jsonResponse({ error: 'database query failed' }, 503);
  }
  const allRows = result.results || [];
  const hasMore = allRows.length > limit;
  const rows = hasMore ? allRows.slice(0, limit) : allRows;
  return jsonResponse({ rows, limit, offset, hasMore }, 200);
}

const worker = {
  /** Route incoming HTTP requests for /v1/batch and /v1/export. */
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/v1/batch' && request.method === 'POST') {
      return handleBatch(request, env);
    }
    if (url.pathname === '/v1/export' && request.method === 'GET') {
      return handleExport(request, env);
    }
    return jsonResponse({ error: 'not found' }, 404);
  },
};

export default worker;

/** Cloudflare Pages Functions handler for same-origin /v1/* telemetry routes. */
export async function onRequest(context) {
  return worker.fetch(context.request, context.env);
}
