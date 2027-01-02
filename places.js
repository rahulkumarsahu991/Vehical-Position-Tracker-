/* =====================================================================
 * Daman Group — Vehicle Position Tracker · where each place is on the map
 *
 * The Calling Sheet has only place names (no GPS), so the map puts a vehicle
 * at its current location's town. "NAME": [latitude, longitude].
 * Spellings that differ only in vowels find the same place by themselves
 * (KESKAL / KESKAAL); other spellings get their own line.
 * A name missing here is looked up once on OpenStreetMap by the website.
 * To fix a wrong / missing place: add or change its line.
 * (approx) = the town / village next to it, the exact spot is not known.
 * ===================================================================== */
window.VPT_PLACES = {
  // ---- Chhattisgarh
  "RAIPUR": [21.2381, 81.6337], "BHILAI": [21.2121, 81.3733], "BHLAI": [21.2121, 81.3733], "DURG": [21.1904, 81.2849],
  "AHIWARA": [21.3633, 81.4222], "JK LAKSHMI": [21.3728, 81.4495], "JK LAKSMI": [21.3728, 81.4495], "RASMADA": [21.2023, 81.2200],
  "JAMUL": [21.2512, 81.3894], "BEMETARA": [21.7154, 81.5345], "SAMBALPUR": [21.6857, 81.2642], "DEVKAR": [21.5649, 81.3179], "DEOKAR": [21.5649, 81.3179],
  "SIMGA": [21.6276, 81.7031], "TILDA": [21.5540, 81.7870], "KHARORA": [21.4004, 81.9264], "ARANG": [21.1986, 81.9660],
  "ABHANPUR": [21.0500, 81.7400], "RAJIM": [20.9685, 81.8797], "KURUD": [20.8594, 81.7100], "DHAMTARI": [20.7071, 81.5496],
  "BHAKHARA": [20.8974, 81.6017], "BAKHARA": [20.8974, 81.6017],   // Dhamtari (office, 18 Dec 2026) — not Bakhara in MP
  "GURUR": [20.6829, 81.4017], "BALOD": [20.7302, 81.2047], "DONDI": [20.4869, 81.0877], "KUSUMKASA": [20.6416, 81.0808], "GUNDARDAHI": [20.9444, 81.2888], "GUNDARDEHI": [20.9444, 81.2888],
  "DALLI RAJHARA": [20.5876, 81.0685], "RAJNANDGAON": [21.0971, 81.0302], "TUMDIBOD": [21.0866, 80.8913],
  "DONGARGAON": [21.0505, 80.8695], "DONGARGARH": [21.1852, 80.7612], "KHAIRAGARH": [21.4166, 80.9818], "CHHURIA": [20.9276, 80.7038],
  "MOHLA": [20.5820, 80.7438], "MANPUR": [20.3747, 80.7252], "KAWARDHA": [22.0059, 81.2332],
  "DEEPASA RICE MIL LOHARA": [21.8342, 81.1252], "LOHARA": [21.8342, 81.1252],
  "BALODA BAZAR": [21.6567, 82.1601], "LAWAN": [21.6416, 82.3411], "SARANGARH": [21.5856, 83.0783], "BHATAPARA": [21.7353, 81.9445], "EMAMI": [21.6295, 82.1216],
  "SHREE CEMENT": [21.6400, 81.7800], "SHERR CEMENT": [21.6400, 81.7800], "SHREE CCEMENT": [21.6400, 81.7800],   // (approx) Simga side
  "MAHASAMUND": [21.1074, 82.0948], "PITHORA": [21.2531, 82.5157], "SARAIPALI": [21.3152, 83.0048],
  "BILASPUR": [22.0797, 82.1409], "MUNGELI": [22.0661, 81.6874], "JANJGIR": [22.0091, 82.5789], "CHAMPA": [22.0308, 82.6460],
  "KORBA": [22.3595, 82.7501], "RAIGARH": [21.8974, 83.3950], "TAMNAR": [22.0902, 83.4410],
  "DHARAMJAIGARH": [22.4596, 83.2089], "DHARAMRAJGARH": [22.4596, 83.2089],
  "KANKER": [20.2693, 81.4932], "CHARAMA": [20.4930, 81.3663], "BHANUPRATAPPUR": [20.3101, 81.0717], "BHANUPRATAPUR": [20.3101, 81.0717], "BHANNUPRATAPPUR": [20.3101, 81.0717], "ANTAGARH": [20.0990, 81.1581],
  "KESKAL": [20.0827, 81.5876], "KESHKAL": [20.0827, 81.5876], "KONDAGAON": [19.5886, 81.6629], "NARAYANPUR": [19.7167, 81.2500],
  "JAGDALPUR": [19.0871, 82.0236], "BASTAR": [19.1191, 81.8292], "DANTEWADA": [18.8999, 81.3504],
  "BACHELI": [18.7039, 81.2387], "KIRANDUL": [18.6389, 81.2599], "SUKMA": [18.3900, 81.6600], "BIJAPUR": [18.7936, 80.8159],

  // ---- Maharashtra
  "NAGPUR": [21.1498, 79.0821], "HINGNA": [21.0752, 78.9684], "BUTTIBORI": [20.9282, 79.0071], "BUTIBORI": [20.9282, 79.0071],
  "KAMPTEE": [21.2171, 79.1964], "KAMTEE": [21.2171, 79.1964], "KHAPERKHEDA": [21.2830, 79.1100], "UMRED": [20.8485, 79.2305],
  "BHANDARA": [21.1667, 79.6500], "PAUNI": [20.7926, 79.6360], "TUMSAR": [21.3820, 79.7500], "BHANDARA STM": [21.1667, 79.6500], "SAKOLI": [21.0833, 79.9833], "ALEBEDAR": [21.1229, 80.0071],
  "TIRORA": [21.4066, 79.9287], "TIRODA": [21.4066, 79.9287], "GONDIA": [21.4552, 80.1963], "DEORI": [21.0700, 80.3700], "AMGAON": [21.3667, 80.3833],
  "WARDHA": [20.7453, 78.6022], "WANI": [20.0574, 78.9565], "WARORA": [20.2343, 79.0028], "YAVATMAL": [20.3888, 78.1204],
  "AMRAVATI": [20.9320, 77.7523], "AMRAWATI": [20.9320, 77.7523], "AKOLA": [20.7002, 77.0082],
  "CHANDRAPUR": [19.9615, 79.2961], "CHADRAPUR": [19.9615, 79.2961], "GOPANI": [20.0113, 79.1894], "PALI": [19.9615, 79.2961],   // GOPANI = Gopani Iron & Power, Tadali; PALI (approx): a village in Chandrapur district (office, 18 Dec 2026), exact spot not known
  "BALLARPUR": [19.8568, 79.3480], "RAJURA": [19.7793, 79.3657], "GHUGHUS": [19.9434, 79.1200],
  "KORPANA": [19.7406, 78.9894], "GADCHANDUR": [19.7359, 79.1746], "GONDPIPRI": [19.7175, 79.6867], "AKSAPUR": [19.7551, 79.6250],
  "MUL": [20.0651, 79.6767], "BHEJGAON": [19.9889, 79.6887], "GUNJEWAHI": [20.2563, 79.8055], "SINDEWAHI": [20.2800, 79.6600],
  "NAGBHID": [20.5842, 79.6820], "BRAHMAPURI": [20.6040, 79.8683], "WADSA": [20.6240, 79.9631], "ARMORI": [20.4711, 79.9795],
  "KURKHEDA": [20.6194, 80.2080], "DHANORA": [20.2710, 80.3095],
  "GADCHIROLI": [20.1809, 79.9861], "GADCHIROULI": [20.1809, 79.9861], "GADHCHIROLI": [20.1809, 79.9861], "CHAMORSHI": [19.9371, 79.8894], "CHAMORSI": [19.9371, 79.8894],
  "KONSARI": [19.7638, 79.8099], "SELUR": [19.8384, 79.7862], "ASTHI": [19.6812, 79.7992], "ASHTI": [19.6812, 79.7992],
  "AHERI": [19.4132, 80.0040], "ALLAPALLI": [19.4298, 80.0611], "ETTAPALLE": [19.5985, 80.2275], "ETAPALLI": [19.5985, 80.2275],
  "SIRONCHA": [18.8482, 79.9639], "BHAMRAGARH": [19.4252, 80.5984], "BHAMRAGAD": [19.4252, 80.5984],
  "GADCHIROULI LAHERI M": [19.4436, 80.7291], "LAHERI": [19.4436, 80.7291],
  "LATUR": [18.4088, 76.5604], "NANDED": [19.1383, 77.3210], "JALNA": [19.8347, 75.8816], "AURANGABAD": [19.8773, 75.3390],
  "PUNE": [18.5214, 73.8545], "MUMBAI": [19.0550, 72.8692],

  // ---- Telangana
  "TELANGANA": [17.8496, 79.1152], "HYDERABAD": [17.3606, 78.4741], "KARIMNAGAR": [18.4348, 79.1328],
  "RAMAGUNDAM": [18.7615, 79.4788], "JYOTINAGAR": [18.7641, 79.4740], "JYOTHINAGAR": [18.7641, 79.4740], "PEDDAPALLI": [18.6150, 79.3740],
  "MANCHERIAL": [18.8714, 79.4443], "BELLAMPALLI": [19.0639, 79.4873], "KAGAZNAGAR": [19.3466, 79.4900], "KAGAJNAGAR": [19.3466, 79.4900], "ASIFABAD": [19.3593, 79.2960],
  "SOMINI": [19.3275, 79.9329], "ADILABAD": [19.6759, 78.5340], "NIZAMABAD": [18.6732, 78.0978], "WARANGAL": [17.9821, 79.5971],
  "KHAMMAM": [17.2465, 80.1500], "KOTHAGUDEM": [17.5513, 80.6145], "BHADRACHALAM": [17.6688, 80.8940],

  // ---- Andhra Pradesh
  "VIZAG PORT": [17.7290, 83.2708], "GANGAVARAM": [17.6366, 83.2240],
  "VISAKHAPATNAM": [17.6936, 83.2921], "VISAKAPATNAM": [17.6936, 83.2921], "VISHAKHAPATNAM": [17.6936, 83.2921], "VIZAG": [17.6936, 83.2921],
  "ANAKAPALLE": [17.6890, 83.0035], "ANKAPALLE": [17.6890, 83.0035], "ANKAPALLI": [17.6743, 83.0007],
  "VIZIANAGARAM": [18.1141, 83.4114], "VIZIANAGRAM": [18.1141, 83.4114], "VIZIANGARAM": [18.1101, 83.3995],
  "BOBBILI": [18.5748, 83.3523], "BOBILI": [18.5748, 83.3523], "SALUR": [18.5176, 83.2050], "PARVATHIPURAM": [18.7832, 83.4279],
  "SRIKAKULAM": [18.2949, 83.8939], "KAKINADA": [16.9437, 82.2351], "RAJAHMUNDRY": [17.0050, 81.7805], "VIJAYAWADA": [16.5115, 80.6160],

  // ---- Odisha
  "KORAPUT": [18.8135, 82.7123], "KORAUT": [18.8135, 82.7123], "KORAPUR": [18.8135, 82.7123], "JEYPORE": [18.8813, 82.5528], "JAYPUR": [18.8813, 82.5528], "SUNKI": [18.5010, 83.0478], "SIMILIGUDA": [18.6752, 82.8589],
  "POTTANGI": [18.5648, 82.9652],
  "RAYAGADA": [19.1712, 83.4163], "BHAWANIPATNA": [19.9105, 83.1678], "NUAPADA": [20.8167, 82.5333], "KHARIAR": [20.2701, 82.7479],
  "BARGARH": [21.3333, 83.6167], "SAMBALPUR ODISHA": [21.4669, 83.9812], "JHARSUGUDA": [21.8554, 84.0062], "SUNDARGARH": [22.1167, 84.0333],
  "ROURKELA": [22.2309, 84.8679], "KOIDA": [21.9204, 85.2769], "JODA": [22.0324, 85.4567], "BARBIL": [22.1049, 85.3690],
  "KEONJHAR": [21.6289, 85.5817], "ANGUL": [20.8400, 85.1016], "TALCHER": [20.9458, 85.2112], "CUTTACK": [20.4686, 85.8792],
  "BHUBANESWAR": [20.2603, 85.8395], "PARADIP": [20.2797, 86.6123], "AGASTINUAGAM": [19.3704, 85.0338],

  // ---- Jharkhand, West Bengal, Madhya Pradesh, others
  "JAMSHEDPUR": [22.8015, 86.2030], "JOJOBERA": [22.7569, 86.2490], "CHAIBASA": [22.5504, 85.8024], "RANCHI": [23.3701, 85.3250], "DHANBAD": [23.7953, 86.4310],
  "BOKARO": [23.6580, 86.0839], "KOLKATA": [22.5726, 88.3639], "HOWRAH": [22.5736, 88.3251],
  "SEONI": [22.0869, 79.5435], "KANHIWADA": [22.2122, 79.7398], "BALAGHAT": [21.8129, 80.1838], "JABALPUR": [23.1702, 79.9325],
  "SATNA": [24.5854, 80.8322], "MAIHAR": [24.2620, 80.7612],
  "BANGLORE": [12.9716, 77.5946], "BANGALORE": [12.9716, 77.5946], "KARNATAK": [15.3173, 75.7139], "KARNATAKA": [15.3173, 75.7139],
  "GUJRAT": [23.0225, 72.5714], "GUJARAT": [23.0225, 72.5714],

  // ---- checked 18 Dec 2026 on the trucks' routes (Google Maps / OpenStreetMap)
  "SHIVRINARAYAN": [21.7218, 82.5949], "SHIVRINRAYAN": [21.7218, 82.5949], "SHIVANINARAYAN": [21.7218, 82.5949],   // Konsari → Champa way
  "KHAROA": [21.4004, 81.9264],   // = Kharora
  "JHALMALA": [20.7170, 81.2388], "ARJUNDA": [20.9511, 81.1989], "DHAMDHA": [21.4603, 81.3303], "JALBANDHA": [21.3655, 81.1568],
  "CHICHOLA": [21.0699, 80.6753], "CHHOTE DONGAR": [19.4579, 81.3364], "CHHOTEDONGAR": [19.4579, 81.3364],
  "SIVNIGUDA": [19.3870, 81.7845],   // Kondagaon → Jagdalpur road (Konsari → Vizianagaram way)
  "SALHEKASA": [21.3040, 80.4910], "SALEKASA": [21.3040, 80.4910], "PANGAON": [21.3430, 80.4858],   // Gondia (Salekasa taluka)
  "MADHELI": [20.3089, 78.8517],   // Warora (Chandrapur)
  "MARKATALO": [20.3026, 81.3240], "MARKATOLA": [20.3026, 81.3240],   // (approx) Markatola, Kanker — there are two near each other
  // ---- told by the office (27 Oct 2026): sheet name = where it is
  "WARSHA": [20.6238, 79.9626],                                  // Desaiganj (Wadsa), Gadchiroli
  "SACHIYAN": [21.0950, 80.9843],                                // Pendri, Rajnandgaon
  "KUMHARA": [25.5992, 85.1849],                                 // Kumhrar, Patna (Bihar)
  "SHIVAY MOTORS": [21.6567, 82.1601],                           // Baloda Bazar
  "TILAI": [21.0971, 81.0302],                                   // (approx) Gathula, Rajnandgaon
  "TOLAGAON": [21.0505, 80.8695],                                // (approx) Dongargaon, Rajnandgaon
  "BHARITOLA": [20.3747, 80.7252], "BARITOLA": [20.3747, 80.7252],                               // (approx) Manpur
  "CHOTEDONGER": [19.4579, 81.3364], "CHOTTE DONGAR": [19.4579, 81.3364],   // = Chhotedongar, Narayanpur (Google Maps, 18 Dec 2026) — same point as CHHOTE DONGAR
  "RAMABHADRAPURAM": [18.4971, 83.2794], "RAMABHADRAMPURAM": [18.4971, 83.2794],   // Salur – Vizianagaram road (Andhra)
  "KAMTHA": [21.5172, 80.3066],                                  // Gondia (Maharashtra)
  "KAPSI": [21.1447, 79.1812], "KAPSI NAGPUR": [21.1447, 79.1812],   // Kapsi Khurd, Nagpur (JK Lakshmi → Kapsi goes over Deori)
  "KAPSEE": [20.0908, 80.6770],                                  // Kapsi, Pakhanjur (Kanker): taken for "KAPSI" on a route over there
  "MAUDA": [21.1438, 79.3956], "MOUDA": [21.1438, 79.3956], "MAUDI": [21.1438, 79.3956],   // NH53 before Nagpur
  "NAGRI": [20.3436, 81.9572],                                   // Dhamtari
  "BERLA": [21.5245, 81.4785], "KASDOL": [21.6194, 82.4271], "HATHBANDH": [21.6274, 81.8461],
  "OFFICE": [21.0914, 80.9726],                                  // the office: Daman Mandeep Roadlines, NH53 just past the Rajnandgaon bypass (Google Maps)
  "DM AGRO": [21.0748, 80.9543], "DM ARGO": [21.0748, 80.9543],  // Banhardi, Rajnandgaon (plus code 3XF3+WP, PIN 491441)
  "KHAPSHI": [16.9364, 74.0181],                                 // Kapshi, Shahuwadi, Kolhapur (Maharashtra)
  // ---- Dhan Markfed (v129, 2 Jan 2027): the paddy villages and storage centres of Balod — positions from GeoNames,
  // which village it is from the Census list (tehsil, Gram Panchayat, neighbours). (?) = our best guess, ask the office
  "FUNDABHATA": [20.8833, 81.3600], "FUNDABHATHA": [20.8833, 81.3600],   // (?) Funda, Gunderdehi — storage centre
  "MALIGHORI": [20.7675, 81.1431], "JAGTARA": [20.6978, 81.2692],       // storage centres: Dondi Lohara · Jagatara near Balod (the small Jagtara is in Gurur)
  "KUWAGONDI": [20.4572, 81.1158], "KUAGONDI": [20.4572, 81.1158], "GUDUM": [20.4450, 81.0882], "GHOTIYA": [20.5892, 81.1772],   // Dondi
  "KOTAGAON": [20.5169, 81.0517], "KATAGAON": [20.5169, 81.0517],       // Dondi; KATAGAON (?) the same
  "SURDONGAR": [20.4720, 81.1450], "SURDONGER": [20.4720, 81.1450], "SHURDONGER": [20.4720, 81.1450],   // Markatola alias Surdongar, Dondi (from its neighbours)
  "BHARITOLA 43": [20.5122, 81.1542], "BHARRITOLA 43": [20.5122, 81.1542], "BARITOLA 43": [20.5122, 81.1542],   // Gram Panchayat "Bharritola 43", Dondi
  "BHARITOLA 36": [20.6403, 81.0558], "BHARRITOLA 36": [20.6403, 81.0558],   // Gram Panchayat "Bharritola 36", Dondi
  "BELMAND": [20.7444, 81.2675], "PONDI": [20.7622, 81.2781], "PARRAS": [20.7403, 81.1953], "PAARAS": [20.7403, 81.1953],   // Balod
  "LATABOD": [20.7897, 81.2575], "LATABOAD": [20.7897, 81.2575], "LATABOR": [20.7897, 81.2575], "PARSADA": [20.8264, 81.1769],   // Balod; PARSADA (?): two more in Gunderdehi
  "SIKOSA": [20.8725, 81.2814], "SAREKA": [20.8522, 81.3136], "SAREKHA": [20.8522, 81.3136], "SIRRI": [21.0400, 81.3758],   // Gunderdehi
  "KALANGPUR": [20.8921, 81.3495], "BHATAGAON B": [20.8444, 81.2881], "BHATAGAON": [20.8444, 81.2881],   // Gunderdehi: Bhathagaon (Bhagwan)
  "SIBDI": [20.9775, 81.1197], "KHURSUNI": [21.0342, 81.1650], "KURDI": [20.8594, 81.2139], "PIRID": [20.8344, 81.1969],   // Arjunda
  "BHARDAKALA": [20.9931, 81.1444], "BARDAKALA": [20.9931, 81.1444], "PARSTARAI": [20.9192, 81.2128],   // Arjunda: Bharda Kalan, Parastarai
  "KANDUL": [20.9481, 81.2408], "KHANDUL": [20.9481, 81.2408], "KANDUR": [20.9481, 81.2408],   // Arjunda; KANDUR (?) the same
  "CHANDANBIRAHI": [20.9189, 81.2686], "CHANDANBIRHI": [20.9189, 81.2686], "CHANDANBHERI": [20.9189, 81.2686],   // (?) Arjunda; another one is in Gurur
  "ARKAR": [20.8519, 81.4661], "AARKAR": [20.8519, 81.4661], "KOSAKONDI": [20.8286, 81.4464], "KOSAGONDI": [20.8286, 81.4464], "DHOBANPURI": [20.7042, 81.3525],   // Gurur
  "FAGUNDAH": [20.7026, 81.4531], "PHAGUNDAH": [20.7026, 81.4531], "FUNDADAH": [20.7026, 81.4531],   // (approx) Phagundah, Gurur; FUNDADAH (?) the same
  "PINKAPAR": [20.9711, 80.9614],                                // (?) Marri Bangla Deori, the big one
  "TELITOLA": [20.5861, 80.7372], "TILITOLA": [20.5861, 80.7372]   // (?) next to Mohla
};

/* A place far off the straight way from A to B that is still right on that route (the lorries' road goes round
 * there): no "current location galat hai" for it on that route. "FROM > TO": ["PLACE", …] */
window.VPT_ROUTE_OK = {
  "SOMINI > KAKINADA": ["KONDAGAON", "VISHAKHAPATNAM", "ANAKAPALLE"],   // told by the office, 27 + 28 Oct 2026 (via Vizag / Anakapalli)
  "KONSARI > VIZIANAGARAM": ["KANKER", "KESKAL"]   // told by the office, 28 Oct 2026 (the lorries go this way)
};
