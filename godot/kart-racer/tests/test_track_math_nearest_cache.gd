extends SceneTree
## Frozen old TrackMath road-query/full-physics behavior and authenticated mounted-frame input.
## Finite road samples are not a continuous-road or visible-mesh certificate.
## Frame104 is a pinned capture from an old-HEAD mounted scene, not a live mount of the current game.
const TRACK = preload("res://scripts/track_math.gd")
const KART = preload("res://scripts/kart_sim.gd")

const FIXTURE := "res://tests/fixtures/joint_game_frame104_old_head.bin"
const FIXTURE_SHA256 := "ed59e6ee6be681cb1e9e3543ed3671d414c7d55239b3d3bc4487bc55c747a35a"
const DT := 0.05
const NEAREST_HASHES := {
	"route_00_free": "612a12edd2b2cc7dc20befb06d0a5d0d037de5d1101366c89b3a5fa381eabbfb",
	"route_00_hint": "363fb4628fa49345c159df170f2baa0a5055d64ae10cc20fbff42eb704481ef5",
	"route_01_free": "e57f86ba563cf35da639b44f1eb7500e82e6c4b14db1488cf756f4ffdef05d49",
	"route_01_hint": "1970d9ca03977ac215d6ba02dbcde4264cad04814b4424da7f6bf0bcf3555cd1",
	"route_02_free": "bec5df6affa3989b11d1d1af728f2c2afc29904fd8c2e6df6b9265a1a4ff46c0",
	"route_02_hint": "04a8e72fe1d4f4c095dba893e621ecb492ed21b3ab23991a2cd9e43d6729cf71",
	"route_03_free": "1c061bca2e81485b63cb9fdb2d2966cef5a721056723ffbd5cf6740fb0715028",
	"route_03_hint": "da6d00468e3ed18277c3e0334f565ed1ba32fe498dbce5f9ca2996ea54181898",
	"route_04_free": "90359e5af434b3fdc26664baf50b7bc247fc8e3ebb9b129562b9532cc8df035f",
	"route_04_hint": "6e53e98c2a9774484927b093af77d1321640ba3f46b5931ef2b2ae5d4fe58e02",
	"route_05_free": "4fe1fcb4600d787b61106e93e685aa7fd93179e46df5bd0fd9d9e5404ab045ea",
	"route_05_hint": "57d832ecb6d05190cc26163616b1768efc7664a7592c175b7444dfd0e4feae26",
	"route_06_free": "45b6446b5f2072d9233f61b147b5cb4e97418751c51bdd728e6cc765e1b07397",
	"route_06_hint": "b7a02478b80c1debe1547454d0a814468cfbf0ba581dc6ee00ea51ba199be689",
	"route_07_free": "a311a6f6fe6e5101d9c9081dcab78af08e8d06d1556a4dd87139f02252930a36",
	"route_07_hint": "ec7d60b040ff63033df40ea17ec85cb432e4d28833510e68fb3c32c194bc0eca",
	"route_08_free": "e4e20472d8c0c0e00ef732fc61c3678f265a0790baf8b1b4d71114dc43ad4e26",
	"route_08_hint": "df5feba42afcaffc143eed7771bd0151bdbf1605f3c64ad7886760be844fba35",
	"route_09_free": "1482b06be8ad8b992bdfb70909c12203994e765e71cfaa88c341c1b151b4d8f2",
	"route_09_hint": "d3974198cb6324d6872eac65f9953b0f04649be2953adfe9236a207909063109",
	"route_10_free": "43fff1c1f955669699fd9274ba4fe62e095b6f3530dc690d33b7fbcac60d08b1",
	"route_10_hint": "7b1204c694823a8d6038e22a449c2575da49857a530efbaf6876dde993dd27b3",
	"route_11_free": "f2ffa944c4a035218f7e697db3caf68ce43133d59cb8b72997a4ff7f9d61fb13",
	"route_11_hint": "22c3f293ee45ae102a465172823c712f394be53536ff5e1d7621bd87b1f7872a",
	"route_12_free": "8026b5d998d248a6828c4559c508c4794e012c41357b02a9d2eb354cb48a6448",
	"route_12_hint": "a1b0d067077f264c1e6c13959082400af0c23504149cb23e0e859cb992bb2313",
	"route_13_free": "2590559f792e68efc702067dccff479afccf6a7a5d5e7a03048448d7da744ebf",
	"route_13_hint": "d0fe8a065926441f54a6f57d743ff4b3cc4ae0cef2f02a519c486edb3d6b5e89",
	"route_14_free": "f7e4b0c2f3579fd3b865774f8755bfbfad4320bd1ed6942caea851071e3031d2",
	"route_14_hint": "69fa16a6dca9b0bbe9056a29a9e191aeddb12bfa492820c78c035344f3dbad4b",
	"route_15_free": "bc8b59ab281c37fdf394fddbda81829a3dc5a6f8bb7f193efdfc77704920dc9a",
	"route_15_hint": "8efe00fbd1f586e8eb2932674c0b9e926619120a95899ac55842d4f4f7759775",
	"route_16_free": "abb948db4480be46036e7432790538f57453cd3f19212a2d5dc61aab50e44be2",
	"route_16_hint": "accad8ebcc1f8ac9fa69493253877f6e745810ffb43ffde67f5d52d3712ade56",
	"route_17_free": "fe601768ccc64370b4d3ca070fb231c550a4591c022ea63c0f98b230ada05f12",
	"route_17_hint": "9ccfac439750695a1f615f0d3a39e73d3d6e003f9ea3c86fb620e0ae98f6f5bf",
	"route_18_free": "ab5f6d51030b8c3f09e19c607805c3083e497654b32daf0494567dd892ba1531",
	"route_18_hint": "9007929ea52db719e3e18d4fc5195e4959e5533ca3eb996fab6d72bb45ddfe8c",
	"route_19_free": "5e2b7eca9e26038c4e89c1d0c70ad050a0709b4e6ba3d03574b94089f69124c1",
	"route_19_hint": "b712180f5808bd0ba6731c47a7945c0e18cdf67e17ba979d50e6f1589fed9a49",
	"route_20_free": "e1bd7874896f8ce05a4b96dbbe10c36a396c3856329f798634bccf02333e0c28",
	"route_20_hint": "fe02e4c07c44f1c7c7f8b5d1087d9b61c8202f502310377d73760035a4a58ce1",
	"route_21_free": "4c05033d27febce7f56ebb98aafbfe4575d95e4eb76421618068d96f9c227c40",
	"route_21_hint": "38f6442772494a1a9ef69c443dfb230965310e24facef2d17c61c5f11744b99c",
	"route_22_free": "cb73e21b78d22ccec1b92921115ea25e724275d727b62fc2158ebec7ac75fe7e",
	"route_22_hint": "e7a0ef120ce0778a3ebc5853d5ce6fc5b098d1d213fe5d2a52489c2b1816f4b6",
	"seam_0_free": "74f29c339277fb39b86001d9f11cfae330e8c242dc0ce644d43eea5b5bfdb5c9",
	"seam_0_hint": "25668e6249f46e2dd6342958ead455d6f877f1b7205d08de436f99b2463cd46f",
	"seam_1_free": "17a2aa753bcfc250e84f077d43719a29d26956bfa4083e9cd65725e7348aa209",
	"seam_1_hint": "a07d2dd9953235f0e3ae4f7537f59b446931ccecf7dd19698d09dbfaaf020d14",
	"seam_2_free": "74f29c339277fb39b86001d9f11cfae330e8c242dc0ce644d43eea5b5bfdb5c9",
	"seam_2_hint": "25668e6249f46e2dd6342958ead455d6f877f1b7205d08de436f99b2463cd46f",
	"seam_3_free": "17a2aa753bcfc250e84f077d43719a29d26956bfa4083e9cd65725e7348aa209",
	"seam_3_hint": "a07d2dd9953235f0e3ae4f7537f59b446931ccecf7dd19698d09dbfaaf020d14",
	"seam_4_free": "74f29c339277fb39b86001d9f11cfae330e8c242dc0ce644d43eea5b5bfdb5c9",
	"seam_4_hint": "25668e6249f46e2dd6342958ead455d6f877f1b7205d08de436f99b2463cd46f",
	"seam_5_free": "17a2aa753bcfc250e84f077d43719a29d26956bfa4083e9cd65725e7348aa209",
	"seam_5_hint": "a07d2dd9953235f0e3ae4f7537f59b446931ccecf7dd19698d09dbfaaf020d14",
	"coarse_tie_000_-1": "2f151f0d29b919066328e1d56cbb084b40743781b2bacb0dbc33b965dd7eb6df",
	"coarse_tie_000_0": "2f151f0d29b919066328e1d56cbb084b40743781b2bacb0dbc33b965dd7eb6df",
	"coarse_tie_000_1": "2f151f0d29b919066328e1d56cbb084b40743781b2bacb0dbc33b965dd7eb6df",
	"coarse_tie_017_-1": "86eb9824d6c77798609d88f48429d938bacfa1c461fc57a72873f0ae2c0d114a",
	"coarse_tie_017_0": "25bb3589bba09e289c04150cf74fd7b39fec8c4b5ac4908b15dc727f7e5243b1",
	"coarse_tie_017_1": "79c076d451d162f7d8b831cd0a23e5f94e078e041dc7a1b2bd715626c12a44c5",
	"coarse_tie_065_-1": "d6483bd2c119ae7e682ef4450b347ee1b1bd3d5bdea145e78c4d5212bf554b80",
	"coarse_tie_065_0": "d6483bd2c119ae7e682ef4450b347ee1b1bd3d5bdea145e78c4d5212bf554b80",
	"coarse_tie_065_1": "d6483bd2c119ae7e682ef4450b347ee1b1bd3d5bdea145e78c4d5212bf554b80",
	"coarse_tie_131_-1": "f53d71e455baa40121039d876b8f2e711833a0260e7ddd8eb4c372833189d80f",
	"coarse_tie_131_0": "f53d71e455baa40121039d876b8f2e711833a0260e7ddd8eb4c372833189d80f",
	"coarse_tie_131_1": "f53d71e455baa40121039d876b8f2e711833a0260e7ddd8eb4c372833189d80f",
	"coarse_tie_254_-1": "f4c0611760ed0d43477bf14629699b3e35c5bf4eea966931752daadb4986c9e5",
	"coarse_tie_254_0": "f4c0611760ed0d43477bf14629699b3e35c5bf4eea966931752daadb4986c9e5",
	"coarse_tie_254_1": "f4c0611760ed0d43477bf14629699b3e35c5bf4eea966931752daadb4986c9e5",
	"edge_49_-1": "bd741f28a9d88171395793802c77970757fed687ad060ab23f6c6086a3548ef2",
	"edge_49_1": "ac8053547cf945e1cf34086406a81670ebdd4b90e66ea41870eac55507188f7f",
	"shoulder_49": "9c52437f9c710b0ded9d876eb8d76e93763889dcd02e61359f1e7f9a3ce6686a",
	"edge_123_-1": "94ee0a1bebca1b01c3218791a3437f8f69a189b43804f8cf8b4e6c52bb8c8292",
	"edge_123_1": "ece710b1213449e62e7ca56314fc22c8e089fbb6f984c7120442fede99d21a6d",
	"shoulder_123": "e69ae950fec962933a66a6f234de193995b5a63138a03c337701827e91526c4c",
	"edge_358_-1": "7f1e84296c8ed5c7c0429bfb09d0da95e33a4dc012db88b31e4cc5961a49bc5a",
	"edge_358_1": "a904647bfbe0a5a6caa0cbf972d09e2231ad79ad93ead21becfa0776c3774fc7",
	"shoulder_358": "467c0d92a484462525adbf6464b7a33d1f0a3d138b78cb2c327a312c6077df50",
	"edge_494_-1": "392b9aedcda667853320da9077c6026b8615ec7d31e5fa42af957711eda07d5c",
	"edge_494_1": "d1aaaf2c6289dd4ad3c0f16819465fb7e9ec8e963bbc83a91352bb528a7a93e0",
	"shoulder_494": "e657a1a4f78e62a349a5379e7cc21001107e02052cc897da84ae6bb0c57ae01a",
	"ambiguous_south": "8bf29e8b05cdff5fc5671c877f451f9bf04a59ebbe87c3711fb22b1a6f6411b8",
	"ambiguous_north": "ac441919b27fa04b1f64706d06a4fe06736b4173a744d1405325c67dd7a59e1a",
	"far_free": "cf000f7426f4a73349c4ba5db274f3311a2681473228131195a5fb11f80c6c41",
	"far_hint": "c295be64dcc6cf4dbe9792124d824be1eb24559ff130d9832c155125faf32bdf",
}
const HEIGHT_HASHES := {
	"route_00_free": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"route_00_hint": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"route_01_free": "3be033fa1f483e9897b552b846de4e87471e4bf70d658cdfce54dba2855f3210",
	"route_01_hint": "784051bbbb1ac95ab9fdde769ae1d5e75e712f3db7cc03d0c24d03ba5efed19f",
	"route_02_free": "7ba9b7a64b2429e03ec30cd7f2c62a57ff24b386c0ec8bc22d7586af6ddc4361",
	"route_02_hint": "c567e3128125bdc7ecaa5b1c400b87a11f09f9c31320d6554bb02a659c512ff0",
	"route_03_free": "5e416fb3a21c3499be100f91256c31084cd739d0ef1d8971392647f729b0293e",
	"route_03_hint": "3dc9f1f38edbfed94c0f6a509ad8dc8a8282f8e141edb650a08ca69a7c7e02d4",
	"route_04_free": "02f6889fe547f06921320e6d2f11a564b5ce4d527ce0e4f290cabfb6d84c4b81",
	"route_04_hint": "969e368e27117c79e8bc3455ecdef759efdcc63d949f4e00585ebff7d9a3d895",
	"route_05_free": "5c449823b15057ea1ed6ff315e6a0aee71cb8d0e65738526d3f2dc3d134fea3b",
	"route_05_hint": "5c449823b15057ea1ed6ff315e6a0aee71cb8d0e65738526d3f2dc3d134fea3b",
	"route_06_free": "5e416fb3a21c3499be100f91256c31084cd739d0ef1d8971392647f729b0293e",
	"route_06_hint": "f256e94fed866a3d43d340accacc40646241111a8ebda5fe8dc53e79586a9f33",
	"route_07_free": "7ba9b7a64b2429e03ec30cd7f2c62a57ff24b386c0ec8bc22d7586af6ddc4361",
	"route_07_hint": "3ce5615a7f6ebb08d86b486a78d6647340d855ac198974f3a08893461cc25853",
	"route_08_free": "6150d719f22adbe88d88fb9a0ad037ad0e3a5a62e99479c5c330001931dd626d",
	"route_08_hint": "12cc49784d71c247a8fb1f8cdd0c687abae6dce9454698075f9099f08e1fc2f9",
	"route_09_free": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"route_09_hint": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"route_10_free": "bffecf1c67fb7cdf1a751bcd61f0865043be75c7f466435718d2710f58d4f71f",
	"route_10_hint": "018ac3b3e554823cbda0776ad4d537a3042a80be88ca87f8fbc1085eea8a2e7d",
	"route_11_free": "315d28d229366e1d79db5977d2b02a82f859b40c5e63e11714b0cabcf7934521",
	"route_11_hint": "9512bbd5e7bf02070ae0b31668d1918f95ad55e3f452a8a45253e08f9895410b",
	"route_12_free": "cde35fc83d385db8a679cd7facb13e3cc0d68f74677ea73841da6a4fb6743e5f",
	"route_12_hint": "411b35bb7224561014ea24cdfc47c558e45889cc609a332d6372fda5b8458512",
	"route_13_free": "02f6889fe547f06921320e6d2f11a564b5ce4d527ce0e4f290cabfb6d84c4b81",
	"route_13_hint": "969e368e27117c79e8bc3455ecdef759efdcc63d949f4e00585ebff7d9a3d895",
	"route_14_free": "5c449823b15057ea1ed6ff315e6a0aee71cb8d0e65738526d3f2dc3d134fea3b",
	"route_14_hint": "5c449823b15057ea1ed6ff315e6a0aee71cb8d0e65738526d3f2dc3d134fea3b",
	"route_15_free": "5e416fb3a21c3499be100f91256c31084cd739d0ef1d8971392647f729b0293e",
	"route_15_hint": "fa0b0e803e50ffffcf43113faea709f6a78bd0d5bd84e3692485ede04e317462",
	"route_16_free": "7ba9b7a64b2429e03ec30cd7f2c62a57ff24b386c0ec8bc22d7586af6ddc4361",
	"route_16_hint": "cf9bcd9f19ea5663d2a4d2d895f278be9a498f07d7bafc1c446f0e4d4c6f2d43",
	"route_17_free": "6150d719f22adbe88d88fb9a0ad037ad0e3a5a62e99479c5c330001931dd626d",
	"route_17_hint": "31185caefd9b573268954f60f3e6b91b194d41550c801cc2cee614c9d9447630",
	"route_18_free": "bffecf1c67fb7cdf1a751bcd61f0865043be75c7f466435718d2710f58d4f71f",
	"route_18_hint": "c5af5dc5b4d2e4431083eebf33bc5bf6cb14e3ea8a048017d2688597abd9887f",
	"route_19_free": "431d106ad25b0a9ec747452126322c3ba6259900cb6ffec3c5577323fa3ee43d",
	"route_19_hint": "e0a5136ec31449025f99387ceaa10daa7a298df92ddd679101ba95d937a41d93",
	"route_20_free": "315d28d229366e1d79db5977d2b02a82f859b40c5e63e11714b0cabcf7934521",
	"route_20_hint": "9cd0b7b9890fea7408fcc5f68eca1ccfd67f40f8243b2441b9571ce1045f2f43",
	"route_21_free": "5c449823b15057ea1ed6ff315e6a0aee71cb8d0e65738526d3f2dc3d134fea3b",
	"route_21_hint": "5c449823b15057ea1ed6ff315e6a0aee71cb8d0e65738526d3f2dc3d134fea3b",
	"route_22_free": "5c449823b15057ea1ed6ff315e6a0aee71cb8d0e65738526d3f2dc3d134fea3b",
	"route_22_hint": "5c449823b15057ea1ed6ff315e6a0aee71cb8d0e65738526d3f2dc3d134fea3b",
	"seam_0_free": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_0_hint": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_1_free": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_1_hint": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_2_free": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_2_hint": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_3_free": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_3_hint": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_4_free": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_4_hint": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_5_free": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"seam_5_hint": "0e1c974f2ffc96cf664120faeabc853beb817421b3a54df4097b94f357e7d774",
	"coarse_tie_000_-1": "4b21faf358426f813623a7a258f597899ff4cf6d54e1e1f59a3e25f2abef1d5c",
	"coarse_tie_000_0": "4b21faf358426f813623a7a258f597899ff4cf6d54e1e1f59a3e25f2abef1d5c",
	"coarse_tie_000_1": "4b21faf358426f813623a7a258f597899ff4cf6d54e1e1f59a3e25f2abef1d5c",
	"coarse_tie_017_-1": "d584d9eee7d15857f670889b5b108b103d3178cb430ae080262a6bd2b0b60656",
	"coarse_tie_017_0": "d584d9eee7d15857f670889b5b108b103d3178cb430ae080262a6bd2b0b60656",
	"coarse_tie_017_1": "739f22dd98db6b5193fcaaf9eefe844023143215164c43c5d94f83f6b7b41f43",
	"coarse_tie_065_-1": "b28172e7784caf86c286ec58981b91b24c6c22c49a155e289b14343f14566758",
	"coarse_tie_065_0": "b28172e7784caf86c286ec58981b91b24c6c22c49a155e289b14343f14566758",
	"coarse_tie_065_1": "b28172e7784caf86c286ec58981b91b24c6c22c49a155e289b14343f14566758",
	"coarse_tie_131_-1": "b71d433fed4d2bccfd1026b9ae23e273f18ad33a0ea82e0cd5656f48308421c2",
	"coarse_tie_131_0": "b71d433fed4d2bccfd1026b9ae23e273f18ad33a0ea82e0cd5656f48308421c2",
	"coarse_tie_131_1": "b71d433fed4d2bccfd1026b9ae23e273f18ad33a0ea82e0cd5656f48308421c2",
	"coarse_tie_254_-1": "9b455089d14f5be8c096611830c70c9f8cdde044d296938240ef77e63a2c6089",
	"coarse_tie_254_0": "9b455089d14f5be8c096611830c70c9f8cdde044d296938240ef77e63a2c6089",
	"coarse_tie_254_1": "9b455089d14f5be8c096611830c70c9f8cdde044d296938240ef77e63a2c6089",
	"edge_49_-1": "cdc704b5dbb2a3d41f413ae5c2e4fab739ea6dfbd7b72a7e7a4552883e8c2ac7",
	"edge_49_1": "afe499c792672c8e6b87c2ffb239f2b46dcfec201069e1c873328d999498cc79",
	"shoulder_49": "774ba8e3214eebc236e8f9a7bdc7c46d391f199b62520109b9a74eb4e4ea43ea",
	"edge_123_-1": "e5192fd9e348700cd44941799d1b01c7cb712a59d26f302fbd878877f83f8f25",
	"edge_123_1": "f0157e27896c007e9d3bbc2ca219d876bf778f3026512c75607635842bfebe92",
	"shoulder_123": "e3b5e7af0dd67707b1d01162974c913cd371fd01894a7a3859dbd8db48355918",
	"edge_358_-1": "e5380102cf797e252638bd3a677ff141ded0b35ef45939ab59cf9bffd9dfd44d",
	"edge_358_1": "7450dc59eb2cc1b37436663fd4b1e64329ba590ddd18cef168464cfa38d86efa",
	"shoulder_358": "0409248970e7dd44f9e3125a662abc318071b610aaa6e2c5e1bca54f0cc7d21a",
	"edge_494_-1": "18ee5fd8a0bd88cdc616fd5a6693aa62717750a7ab00cc0f94c5b3ee9fb97a76",
	"edge_494_1": "98b37ce73e0464171b1a77e89e8af80a3afc58c7f6bf54898fc6e503c8bfbd5e",
	"shoulder_494": "08d77619ba7e2b4e27e2d7a6c67837caa7c4da834629671b7129761ba11d71c3",
	"ambiguous_south": "35be322d094f9d154a8aba4733b8497f180353bd7ae7b0a15f90b586b549f28b",
	"ambiguous_north": "35be322d094f9d154a8aba4733b8497f180353bd7ae7b0a15f90b586b549f28b",
	"far_free": "35be322d094f9d154a8aba4733b8497f180353bd7ae7b0a15f90b586b549f28b",
	"far_hint": "35be322d094f9d154a8aba4733b8497f180353bd7ae7b0a15f90b586b549f28b",
}
const STEP_HASHES := {
	"race_drift": "b991ea7d7046b43adbdf1ad23d051b1c2961e38ef5ea5c63f14c159577516032",
	"race_charged_release": "414afb1059f56d51200846be7a901663e7bde736c7b57b579549075c2b5c1248",
	"race_boost_before": "8f8bd62b58095019b4379f059ebb9955bb0adf4fb2c92be95afbf0a6fb3ab33c",
	"race_boost_after": "6eb5d54def635874c8d3137fda9f050b54d3d334438b93cb8d82a71c16a608c5",
	"dune_offroad": "f3dca6b989e5adf17c1fe700facf522312653ed005b32bb9e88278674e015442",
	"dune_brake": "72c3401b7a3287b9e36d72c94d89665ea1c5d4b0a3aec7532c23f73de1133fd6",
	"quad_low": "91333351df5431865db88cd2a0f58a19e3f0753d277cc9382636962c656f675f",
	"quad_drift": "0b1c34dead4d528038e2d0a92839ee7bd2f0d5bc685c9854fed0147de178fe33",
	"standard_brake": "464708e43524bec469a4f064c109aafcb38a6aa9508ef6327941a3ba3d11ba94",
	"standard_offroad": "96b51b92eddc05c4ff1e50e5575153ce62509865d1b4f96451368d41aeedb3f8",
}

var checks := 0
var failures := 0

func _check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)

func _hash(value: Variant) -> String:
	var context := HashingContext.new()
	context.start(HashingContext.HASH_SHA256)
	context.update(var_to_bytes(value))
	return context.finish().hex_encode()

func _fixture_payload_authenticated(payload: PackedByteArray) -> bool:
	if payload.is_empty():
		return false
	var context := HashingContext.new()
	if context.start(HashingContext.HASH_SHA256) != OK or context.update(payload) != OK:
		return false
	return context.finish().hex_encode() == FIXTURE_SHA256

func _compare(group: String, name: String, value: Variant, baselines: Dictionary) -> void:
	var digest := _hash(value)
	_check(baselines.has(name) and digest == baselines[name], "%s %s: complete serialized output differs from frozen original (observed %s)" % [group, name, digest])

func _add(cases: Array[Dictionary], name: String, position: Vector3, hint: float) -> void:
	cases.append({"name": name, "position": position, "hint": hint})

func _nearest_cases() -> Array[Dictionary]:
	var cases: Array[Dictionary] = []
	var q := PI * 0.5
	var wave_onset := q * (TRACK.STRAIGHT_LENGTH / (2.0 * TRACK.SIDE_HALF))
	var route: Array[float] = [0.0, q * 0.25, q * 0.5, q * 0.75, q * 0.99,
		q, q * 1.25, q * 1.5, q * 1.99,
		2.0 * q, 2.0 * q + wave_onset - 0.00001, 2.0 * q + wave_onset + 0.00001,
		2.0 * q + wave_onset + 0.4, 2.0 * q + q * 0.99,
		3.0 * q, 3.0 * q + 0.25 * q, 3.0 * q + 0.5 * q, 3.0 * q + 0.99 * q,
		wave_onset - 0.00001, wave_onset, wave_onset + 0.00001, q - 0.00001, q + 0.00001]
	for i in range(route.size()):
		var t := route[i]
		var center: Vector3 = TRACK.center(t)
		var direction: Vector3 = TRACK.tangent(t)
		var side := Vector3(-direction.z, 0.0, direction.x)
		_add(cases, "route_%02d_free" % i, center + Vector3(0.0, float(i % 3) * 0.37, 0.0), -1.0)
		_add(cases, "route_%02d_hint" % i, center + side * (0.7 + float(i % 5) * 1.17) + Vector3(0.0, -0.42, 0.0), fposmod(t + 0.17, TAU))
	for i in range(6):
		var t := float([-0.0000001, 0.0000001, TAU - 0.0000001, TAU + 0.0000001, -TAU - 0.0000001, -TAU + 0.0000001][i])
		_add(cases, "seam_%d_free" % i, TRACK.center(t) + Vector3(0.001, 0.74, 0.004), -1.0)
		_add(cases, "seam_%d_hint" % i, TRACK.center(t) + Vector3(-0.002, -0.5, 0.003), TAU - 0.0002 if i % 2 == 0 else 0.0002)
	var interval := TAU / float(TRACK.NEAREST_SAMPLES)
	for index in [0, 17, 65, 131, 254]:
		var a: Vector3 = TRACK.center(float(index) * interval)
		var b: Vector3 = TRACK.center(float(index + 1) * interval)
		var mid := (a + b) * 0.5
		for shift in [-0.000001, 0.0, 0.000001]:
			_add(cases, "coarse_tie_%03d_%d" % [index, 1 if shift > 0.0 else (-1 if shift < 0.0 else 0)], mid + Vector3(shift, 2.0, -shift), float(index) * interval)
	for t in [0.49, 1.23, 3.58, 4.94]:
		var center: Vector3 = TRACK.center(t)
		var tangent: Vector3 = TRACK.tangent(t)
		var side := Vector3(-tangent.z, 0.0, tangent.x)
		var w: float = TRACK.half_width(t)
		for delta in [-0.0001, 0.0001]:
			_add(cases, "edge_%d_%d" % [int(t * 100.0), 1 if delta > 0.0 else -1], center + side * (w + delta) + Vector3(0.0, 0.08, 0.0), t)
		_add(cases, "shoulder_%d" % int(t * 100.0), center + side * (w + 1.0), -1.0)
	_add(cases, "ambiguous_south", Vector3(0.0, 50.0, 0.0), 0.02)
	_add(cases, "ambiguous_north", Vector3(0.0, 50.0, 0.0), PI + 0.02)
	_add(cases, "far_free", Vector3(400.0, -75.0, -410.0), -1.0)
	_add(cases, "far_hint", Vector3(-410.0, 80.0, 400.0), 4.81)
	return cases

func _steps() -> Array[Dictionary]:
	var base: Dictionary = KART.start_state(0.47)
	base.speed = 22.0
	base.metadata = {"nested": ["frozen", {"marker": 11}]}
	var charged: Dictionary = base.duplicate(true)
	charged.drift_active = true
	charged.drift_charge = 0.36
	var drifting: Dictionary = base.duplicate(true)
	drifting.slip = 0.07
	var boosting: Dictionary = base.duplicate(true)
	boosting.boost_left = 0.02
	boosting.speed = 27.0
	var offroad: Dictionary = base.duplicate(true)
	var tangent: Vector3 = TRACK.tangent(0.47)
	offroad.position += Vector3(-tangent.z, 0.0, tangent.x) * 9.0
	offroad.on_road = true
	var low: Dictionary = KART.start_state(2.5)
	low.speed = 4.7
	return [
		{"name": "race_drift", "state": drifting, "gas": 1.0, "brake": 0.0, "steer": 0.8, "dt": DT, "family": "race", "drift": true},
		{"name": "race_charged_release", "state": charged, "gas": 1.0, "brake": 0.0, "steer": 0.7, "dt": DT, "family": "race", "drift": false},
		{"name": "race_boost_before", "state": boosting, "gas": 1.0, "brake": 0.0, "steer": -0.3, "dt": 0.019, "family": "race", "drift": false},
		{"name": "race_boost_after", "state": boosting, "gas": 1.0, "brake": 0.0, "steer": -0.3, "dt": 0.021, "family": "race", "drift": false},
		{"name": "dune_offroad", "state": offroad, "gas": 1.0, "brake": 0.0, "steer": -0.65, "dt": DT, "family": "dune", "drift": false},
		{"name": "dune_brake", "state": base, "gas": 0.0, "brake": 1.0, "steer": 0.4, "dt": DT, "family": "dune", "drift": false},
		{"name": "quad_low", "state": low, "gas": 1.0, "brake": 0.0, "steer": -0.35, "dt": DT, "family": "quad", "drift": false},
		{"name": "quad_drift", "state": base, "gas": 0.8, "brake": 0.0, "steer": -0.6, "dt": DT, "family": "quad", "drift": true},
		{"name": "standard_brake", "state": base, "gas": 0.0, "brake": 0.7, "steer": 0.2, "dt": DT, "family": "standard", "drift": false},
		{"name": "standard_offroad", "state": offroad, "gas": 0.2, "brake": 0.0, "steer": 0.5, "dt": DT, "family": "standard", "drift": false},
	]

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var has_cached := false
	var track_script: Script = TRACK
	for method in track_script.get_script_method_list():
		has_cached = has_cached or method.name == "nearest_cached"
	var cases := _nearest_cases()
	_check(NEAREST_HASHES.size() == cases.size() and HEIGHT_HASHES.size() == cases.size(), "every named nearest and surface-height fixture has exactly one frozen hash")
	for fixture in cases:
		var nearest: Dictionary = TRACK.nearest(fixture.position, fixture.hint)
		_check(nearest.size() == 5 and nearest.has_all(["t", "center", "planar_distance", "distance3d", "half_width"]), "%s original nearest has all five fields" % fixture.name)
		_compare("nearest", fixture.name, nearest, NEAREST_HASHES)
		_compare("height", fixture.name, TRACK.surface_height(fixture.position), HEIGHT_HASHES)
		if has_cached:
			var cached: Dictionary = Callable(TRACK, "nearest_cached").call(fixture.position, fixture.hint)
			_check(var_to_bytes(cached) == var_to_bytes(nearest), "%s accelerated nearest matches all five fields byte-for-byte" % fixture.name)
	var steps := _steps()
	_check(STEP_HASHES.size() == steps.size(), "every named complete physics step has exactly one frozen hash")
	for fixture in steps:
		var original: Dictionary = fixture.state.duplicate(true)
		var full: Dictionary = KART.step(fixture.state, fixture.gas, fixture.brake, fixture.steer, fixture.dt, fixture.family, fixture.drift)
		_compare("step", fixture.name, full, STEP_HASHES)
		_check(fixture.state == original, "%s full step leaves caller state unchanged" % fixture.name)
	_check(has_cached, "TrackMath.nearest_cached must exist for byte-exact accelerated comparisons")
	_check(not _fixture_payload_authenticated(PackedByteArray()), "empty frame104 payload must be rejected before deserialization")
	var payload := PackedByteArray()
	if FileAccess.file_exists(FIXTURE):
		payload = FileAccess.get_file_as_bytes(FIXTURE)
	var fixture_ok := _fixture_payload_authenticated(payload)
	_check(fixture_ok, "old-HEAD frame104 loaded payload has pinned SHA-256 before deserialization")
	if fixture_ok:
		var tampered := payload.duplicate()
		tampered[0] = tampered[0] ^ 1
		_check(not _fixture_payload_authenticated(tampered), "tampered loaded frame104 payload must be rejected before deserialization")
		if failures == 0:
			var decoded: Variant = bytes_to_var(payload)
			var frame: Dictionary = decoded if decoded is Dictionary else {}
			_check(decoded is Dictionary and var_to_bytes(decoded) == payload and frame.get("phase") == "playing" and frame.get("elapsed") is float and is_equal_approx(float(frame.elapsed), 5.2), "old-HEAD frame104 round-trips with 104 original 0.05s ticks")
			if failures == 0:
				var snapshot: Dictionary = frame.get("snapshot", {}) if frame.get("snapshot") is Dictionary else {}
				var player: Dictionary = snapshot.get("player", {}) if snapshot.get("player") is Dictionary else {}
				var rivals: Array = snapshot.get("rivals", []) if snapshot.get("rivals") is Array else []
				var loadouts: Array = frame.get("rival_loadouts", []) if frame.get("rival_loadouts") is Array else []
				_check(frame.get("snapshot") is Dictionary and player.get("id") == "player" and rivals.map(func(row): return row.get("id") if row is Dictionary else "") == ["rival_0", "rival_1", "rival_2"] and loadouts.size() == 3, "old-HEAD fixture carries four physical identities and mounted loadouts")

	print("test_track_math_nearest_cache: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
