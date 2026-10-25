// Independent factual topology transcription checked against the cited Hasbro rules and board images.
// Copied from the reviewed reference, never generated from production map data.
// No Hasbro board artwork or polygon coordinates are included.
export const CLASSIC_RISK_REFERENCE = {
  "id": "earth-classic-v1",
  "referenceEdition": "Classic English 42-territory RISK topology, traditional Quebec/Ukraine/Congo/Siam labels",
  "territoryCount": 42,
  "edgeCount": 83,
  "continentCount": 6,
  "sources": [
    {
      "id": "hasbro-1959",
      "url": "https://www.hasbro.com/common/instruct/risk1959.pdf",
      "publisher": "Hasbro / Parker Brothers",
      "printedPages": [
        2,
        3,
        4
      ],
      "supports": "Printed p3 explicitly lists all territories by continent; p4 explicitly lists all six bonuses; p2 explains that territory boundaries are gameplay abstractions, not accurate national boundaries."
    },
    {
      "id": "hasbro-classic",
      "url": "https://www.hasbro.com/common/instruct/risk.pdf",
      "publisher": "Hasbro / Parker Brothers",
      "printedPages": [
        3,
        8
      ],
      "supports": "42 territories, six continents, border or dashed-line adjacency; p8 explicitly confirms Alaska-Kamchatka wrap, all four Greenland neighbors, and examples of North Africa connections."
    },
    {
      "id": "hasbro-b7404-2016",
      "url": "https://www.hasbro.com/common/documents/DAD2886D1C4311DDBD0B0800200C9A66/F56A63AE8FA145D9B82A5FA3919CA3A5.pdf",
      "publisher": "Hasbro",
      "pdfPageIndex": 6,
      "printedPages": [
        3
      ],
      "supports": "Full board image inspected from printed p3, including continent bonuses and later territory labels. Board image is low resolution but original embedded image can be extracted."
    },
    {
      "id": "hasbro-2008",
      "url": "https://www.hasbro.com/common/documents/430e4f3f6bfd10148a8ef35124427085/D5AA11E450569047F501216DFDB18687.pdf",
      "publisher": "Hasbro",
      "pdfPageIndex": 0,
      "supports": "Full board diagram and illustrated sea routes; rules explicitly confirm Brazil-North Africa adjacency."
    }
  ],
  "verificationNotes": [
    "Names and bonuses are explicit text facts in the 1959 rules. The graph is a transcribed undirected reference fixture checked against official board illustrations; 83 is computed from this edge list rather than quoted from the Hasbro rules.",
    "Sea-route classification assumes a modern boardlike drawing where Greenland is a separate island. Older board drawings can attach Canadian islands/mainland to Greenland; preserve graph edges even when drawing them differently.",
    "Egypt-Middle East is a land/Sinai connection in this classification. Southern Europe-Middle East and Scandinavia-Ukraine are also land connections.",
    "Keep East Africa-Middle East. Do not remove it merely because a low-resolution board image makes the route hard to see. Some special editions differ from this canonical graph.",
    "This fixture records factual game topology, not copyrighted board artwork or polygon coordinates."
  ],
  "editionAliases": {
    "quebec": [
      "Eastern Canada"
    ],
    "ukraine": [
      "Russia"
    ],
    "congo": [
      "Central Africa"
    ],
    "siam": [
      "Southeast Asia"
    ]
  },
  "continents": [
    {
      "id": "north-america",
      "name": "North America",
      "bonus": 5,
      "territoryIds": [
        "alaska",
        "northwest-territory",
        "greenland",
        "alberta",
        "ontario",
        "quebec",
        "western-united-states",
        "eastern-united-states",
        "central-america"
      ]
    },
    {
      "id": "south-america",
      "name": "South America",
      "bonus": 2,
      "territoryIds": [
        "venezuela",
        "peru",
        "brazil",
        "argentina"
      ]
    },
    {
      "id": "europe",
      "name": "Europe",
      "bonus": 5,
      "territoryIds": [
        "iceland",
        "great-britain",
        "scandinavia",
        "northern-europe",
        "western-europe",
        "southern-europe",
        "ukraine"
      ]
    },
    {
      "id": "africa",
      "name": "Africa",
      "bonus": 3,
      "territoryIds": [
        "north-africa",
        "egypt",
        "east-africa",
        "congo",
        "south-africa",
        "madagascar"
      ]
    },
    {
      "id": "asia",
      "name": "Asia",
      "bonus": 7,
      "territoryIds": [
        "ural",
        "siberia",
        "yakutsk",
        "kamchatka",
        "irkutsk",
        "afghanistan",
        "china",
        "mongolia",
        "japan",
        "middle-east",
        "india",
        "siam"
      ]
    },
    {
      "id": "australia",
      "name": "Australia",
      "bonus": 2,
      "territoryIds": [
        "indonesia",
        "new-guinea",
        "western-australia",
        "eastern-australia"
      ]
    }
  ],
  "territories": [
    {
      "id": "alaska",
      "name": "Alaska",
      "continentId": "north-america"
    },
    {
      "id": "northwest-territory",
      "name": "Northwest Territory",
      "continentId": "north-america"
    },
    {
      "id": "greenland",
      "name": "Greenland",
      "continentId": "north-america"
    },
    {
      "id": "alberta",
      "name": "Alberta",
      "continentId": "north-america"
    },
    {
      "id": "ontario",
      "name": "Ontario",
      "continentId": "north-america"
    },
    {
      "id": "quebec",
      "name": "Quebec",
      "continentId": "north-america"
    },
    {
      "id": "western-united-states",
      "name": "Western United States",
      "continentId": "north-america"
    },
    {
      "id": "eastern-united-states",
      "name": "Eastern United States",
      "continentId": "north-america"
    },
    {
      "id": "central-america",
      "name": "Central America",
      "continentId": "north-america"
    },
    {
      "id": "venezuela",
      "name": "Venezuela",
      "continentId": "south-america"
    },
    {
      "id": "peru",
      "name": "Peru",
      "continentId": "south-america"
    },
    {
      "id": "brazil",
      "name": "Brazil",
      "continentId": "south-america"
    },
    {
      "id": "argentina",
      "name": "Argentina",
      "continentId": "south-america"
    },
    {
      "id": "iceland",
      "name": "Iceland",
      "continentId": "europe"
    },
    {
      "id": "great-britain",
      "name": "Great Britain",
      "continentId": "europe"
    },
    {
      "id": "scandinavia",
      "name": "Scandinavia",
      "continentId": "europe"
    },
    {
      "id": "northern-europe",
      "name": "Northern Europe",
      "continentId": "europe"
    },
    {
      "id": "western-europe",
      "name": "Western Europe",
      "continentId": "europe"
    },
    {
      "id": "southern-europe",
      "name": "Southern Europe",
      "continentId": "europe"
    },
    {
      "id": "ukraine",
      "name": "Ukraine",
      "continentId": "europe"
    },
    {
      "id": "north-africa",
      "name": "North Africa",
      "continentId": "africa"
    },
    {
      "id": "egypt",
      "name": "Egypt",
      "continentId": "africa"
    },
    {
      "id": "east-africa",
      "name": "East Africa",
      "continentId": "africa"
    },
    {
      "id": "congo",
      "name": "Congo",
      "continentId": "africa"
    },
    {
      "id": "south-africa",
      "name": "South Africa",
      "continentId": "africa"
    },
    {
      "id": "madagascar",
      "name": "Madagascar",
      "continentId": "africa"
    },
    {
      "id": "ural",
      "name": "Ural",
      "continentId": "asia"
    },
    {
      "id": "siberia",
      "name": "Siberia",
      "continentId": "asia"
    },
    {
      "id": "yakutsk",
      "name": "Yakutsk",
      "continentId": "asia"
    },
    {
      "id": "kamchatka",
      "name": "Kamchatka",
      "continentId": "asia"
    },
    {
      "id": "irkutsk",
      "name": "Irkutsk",
      "continentId": "asia"
    },
    {
      "id": "afghanistan",
      "name": "Afghanistan",
      "continentId": "asia"
    },
    {
      "id": "china",
      "name": "China",
      "continentId": "asia"
    },
    {
      "id": "mongolia",
      "name": "Mongolia",
      "continentId": "asia"
    },
    {
      "id": "japan",
      "name": "Japan",
      "continentId": "asia"
    },
    {
      "id": "middle-east",
      "name": "Middle East",
      "continentId": "asia"
    },
    {
      "id": "india",
      "name": "India",
      "continentId": "asia"
    },
    {
      "id": "siam",
      "name": "Siam",
      "continentId": "asia"
    },
    {
      "id": "indonesia",
      "name": "Indonesia",
      "continentId": "australia"
    },
    {
      "id": "new-guinea",
      "name": "New Guinea",
      "continentId": "australia"
    },
    {
      "id": "western-australia",
      "name": "Western Australia",
      "continentId": "australia"
    },
    {
      "id": "eastern-australia",
      "name": "Eastern Australia",
      "continentId": "australia"
    }
  ],
  "edges": [
    [
      "afghanistan",
      "china"
    ],
    [
      "afghanistan",
      "india"
    ],
    [
      "afghanistan",
      "middle-east"
    ],
    [
      "afghanistan",
      "ukraine"
    ],
    [
      "afghanistan",
      "ural"
    ],
    [
      "alaska",
      "alberta"
    ],
    [
      "alaska",
      "kamchatka"
    ],
    [
      "alaska",
      "northwest-territory"
    ],
    [
      "alberta",
      "northwest-territory"
    ],
    [
      "alberta",
      "ontario"
    ],
    [
      "alberta",
      "western-united-states"
    ],
    [
      "argentina",
      "brazil"
    ],
    [
      "argentina",
      "peru"
    ],
    [
      "brazil",
      "north-africa"
    ],
    [
      "brazil",
      "peru"
    ],
    [
      "brazil",
      "venezuela"
    ],
    [
      "central-america",
      "eastern-united-states"
    ],
    [
      "central-america",
      "venezuela"
    ],
    [
      "central-america",
      "western-united-states"
    ],
    [
      "china",
      "india"
    ],
    [
      "china",
      "mongolia"
    ],
    [
      "china",
      "siam"
    ],
    [
      "china",
      "siberia"
    ],
    [
      "china",
      "ural"
    ],
    [
      "congo",
      "east-africa"
    ],
    [
      "congo",
      "north-africa"
    ],
    [
      "congo",
      "south-africa"
    ],
    [
      "east-africa",
      "egypt"
    ],
    [
      "east-africa",
      "madagascar"
    ],
    [
      "east-africa",
      "middle-east"
    ],
    [
      "east-africa",
      "north-africa"
    ],
    [
      "east-africa",
      "south-africa"
    ],
    [
      "eastern-australia",
      "new-guinea"
    ],
    [
      "eastern-australia",
      "western-australia"
    ],
    [
      "eastern-united-states",
      "ontario"
    ],
    [
      "eastern-united-states",
      "quebec"
    ],
    [
      "eastern-united-states",
      "western-united-states"
    ],
    [
      "egypt",
      "middle-east"
    ],
    [
      "egypt",
      "north-africa"
    ],
    [
      "egypt",
      "southern-europe"
    ],
    [
      "great-britain",
      "iceland"
    ],
    [
      "great-britain",
      "northern-europe"
    ],
    [
      "great-britain",
      "scandinavia"
    ],
    [
      "great-britain",
      "western-europe"
    ],
    [
      "greenland",
      "iceland"
    ],
    [
      "greenland",
      "northwest-territory"
    ],
    [
      "greenland",
      "ontario"
    ],
    [
      "greenland",
      "quebec"
    ],
    [
      "iceland",
      "scandinavia"
    ],
    [
      "india",
      "middle-east"
    ],
    [
      "india",
      "siam"
    ],
    [
      "indonesia",
      "new-guinea"
    ],
    [
      "indonesia",
      "siam"
    ],
    [
      "indonesia",
      "western-australia"
    ],
    [
      "irkutsk",
      "kamchatka"
    ],
    [
      "irkutsk",
      "mongolia"
    ],
    [
      "irkutsk",
      "siberia"
    ],
    [
      "irkutsk",
      "yakutsk"
    ],
    [
      "japan",
      "kamchatka"
    ],
    [
      "japan",
      "mongolia"
    ],
    [
      "kamchatka",
      "mongolia"
    ],
    [
      "kamchatka",
      "yakutsk"
    ],
    [
      "madagascar",
      "south-africa"
    ],
    [
      "middle-east",
      "southern-europe"
    ],
    [
      "middle-east",
      "ukraine"
    ],
    [
      "mongolia",
      "siberia"
    ],
    [
      "new-guinea",
      "western-australia"
    ],
    [
      "north-africa",
      "southern-europe"
    ],
    [
      "north-africa",
      "western-europe"
    ],
    [
      "northern-europe",
      "scandinavia"
    ],
    [
      "northern-europe",
      "southern-europe"
    ],
    [
      "northern-europe",
      "ukraine"
    ],
    [
      "northern-europe",
      "western-europe"
    ],
    [
      "northwest-territory",
      "ontario"
    ],
    [
      "ontario",
      "quebec"
    ],
    [
      "ontario",
      "western-united-states"
    ],
    [
      "peru",
      "venezuela"
    ],
    [
      "scandinavia",
      "ukraine"
    ],
    [
      "siberia",
      "ural"
    ],
    [
      "siberia",
      "yakutsk"
    ],
    [
      "southern-europe",
      "ukraine"
    ],
    [
      "southern-europe",
      "western-europe"
    ],
    [
      "ukraine",
      "ural"
    ]
  ],
  "adjacency": {
    "alaska": [
      "northwest-territory",
      "alberta",
      "kamchatka"
    ],
    "northwest-territory": [
      "alaska",
      "alberta",
      "ontario",
      "greenland"
    ],
    "greenland": [
      "northwest-territory",
      "ontario",
      "quebec",
      "iceland"
    ],
    "alberta": [
      "alaska",
      "northwest-territory",
      "ontario",
      "western-united-states"
    ],
    "ontario": [
      "northwest-territory",
      "greenland",
      "quebec",
      "alberta",
      "western-united-states",
      "eastern-united-states"
    ],
    "quebec": [
      "greenland",
      "ontario",
      "eastern-united-states"
    ],
    "western-united-states": [
      "alberta",
      "ontario",
      "eastern-united-states",
      "central-america"
    ],
    "eastern-united-states": [
      "ontario",
      "quebec",
      "western-united-states",
      "central-america"
    ],
    "central-america": [
      "western-united-states",
      "eastern-united-states",
      "venezuela"
    ],
    "venezuela": [
      "central-america",
      "peru",
      "brazil"
    ],
    "peru": [
      "venezuela",
      "brazil",
      "argentina"
    ],
    "brazil": [
      "venezuela",
      "peru",
      "argentina",
      "north-africa"
    ],
    "argentina": [
      "peru",
      "brazil"
    ],
    "iceland": [
      "greenland",
      "great-britain",
      "scandinavia"
    ],
    "great-britain": [
      "iceland",
      "scandinavia",
      "northern-europe",
      "western-europe"
    ],
    "scandinavia": [
      "iceland",
      "great-britain",
      "northern-europe",
      "ukraine"
    ],
    "northern-europe": [
      "great-britain",
      "scandinavia",
      "ukraine",
      "southern-europe",
      "western-europe"
    ],
    "western-europe": [
      "great-britain",
      "northern-europe",
      "southern-europe",
      "north-africa"
    ],
    "southern-europe": [
      "western-europe",
      "northern-europe",
      "ukraine",
      "middle-east",
      "egypt",
      "north-africa"
    ],
    "ukraine": [
      "scandinavia",
      "northern-europe",
      "southern-europe",
      "ural",
      "afghanistan",
      "middle-east"
    ],
    "north-africa": [
      "brazil",
      "western-europe",
      "southern-europe",
      "egypt",
      "east-africa",
      "congo"
    ],
    "egypt": [
      "north-africa",
      "southern-europe",
      "middle-east",
      "east-africa"
    ],
    "east-africa": [
      "north-africa",
      "egypt",
      "middle-east",
      "congo",
      "south-africa",
      "madagascar"
    ],
    "congo": [
      "north-africa",
      "east-africa",
      "south-africa"
    ],
    "south-africa": [
      "congo",
      "east-africa",
      "madagascar"
    ],
    "madagascar": [
      "east-africa",
      "south-africa"
    ],
    "ural": [
      "ukraine",
      "siberia",
      "china",
      "afghanistan"
    ],
    "siberia": [
      "ural",
      "yakutsk",
      "irkutsk",
      "mongolia",
      "china"
    ],
    "yakutsk": [
      "siberia",
      "irkutsk",
      "kamchatka"
    ],
    "kamchatka": [
      "yakutsk",
      "irkutsk",
      "mongolia",
      "japan",
      "alaska"
    ],
    "irkutsk": [
      "siberia",
      "yakutsk",
      "kamchatka",
      "mongolia"
    ],
    "afghanistan": [
      "ukraine",
      "ural",
      "china",
      "india",
      "middle-east"
    ],
    "china": [
      "ural",
      "siberia",
      "mongolia",
      "afghanistan",
      "india",
      "siam"
    ],
    "mongolia": [
      "siberia",
      "irkutsk",
      "kamchatka",
      "japan",
      "china"
    ],
    "japan": [
      "kamchatka",
      "mongolia"
    ],
    "middle-east": [
      "ukraine",
      "southern-europe",
      "egypt",
      "east-africa",
      "afghanistan",
      "india"
    ],
    "india": [
      "middle-east",
      "afghanistan",
      "china",
      "siam"
    ],
    "siam": [
      "china",
      "india",
      "indonesia"
    ],
    "indonesia": [
      "siam",
      "new-guinea",
      "western-australia"
    ],
    "new-guinea": [
      "indonesia",
      "western-australia",
      "eastern-australia"
    ],
    "western-australia": [
      "indonesia",
      "new-guinea",
      "eastern-australia"
    ],
    "eastern-australia": [
      "new-guinea",
      "western-australia"
    ]
  },
  "seaRoutes": [
    [
      "alaska",
      "kamchatka"
    ],
    [
      "brazil",
      "north-africa"
    ],
    [
      "east-africa",
      "madagascar"
    ],
    [
      "east-africa",
      "middle-east"
    ],
    [
      "eastern-australia",
      "new-guinea"
    ],
    [
      "egypt",
      "southern-europe"
    ],
    [
      "great-britain",
      "iceland"
    ],
    [
      "great-britain",
      "northern-europe"
    ],
    [
      "great-britain",
      "scandinavia"
    ],
    [
      "great-britain",
      "western-europe"
    ],
    [
      "greenland",
      "iceland"
    ],
    [
      "greenland",
      "northwest-territory"
    ],
    [
      "greenland",
      "ontario"
    ],
    [
      "greenland",
      "quebec"
    ],
    [
      "iceland",
      "scandinavia"
    ],
    [
      "indonesia",
      "new-guinea"
    ],
    [
      "indonesia",
      "siam"
    ],
    [
      "indonesia",
      "western-australia"
    ],
    [
      "japan",
      "kamchatka"
    ],
    [
      "japan",
      "mongolia"
    ],
    [
      "madagascar",
      "south-africa"
    ],
    [
      "new-guinea",
      "western-australia"
    ],
    [
      "north-africa",
      "southern-europe"
    ],
    [
      "north-africa",
      "western-europe"
    ]
  ],
  "wrapRoutes": [
    [
      "alaska",
      "kamchatka"
    ]
  ],
  "intercontinentalEdges": [
    [
      "afghanistan",
      "ukraine"
    ],
    [
      "alaska",
      "kamchatka"
    ],
    [
      "brazil",
      "north-africa"
    ],
    [
      "central-america",
      "venezuela"
    ],
    [
      "east-africa",
      "middle-east"
    ],
    [
      "egypt",
      "middle-east"
    ],
    [
      "egypt",
      "southern-europe"
    ],
    [
      "greenland",
      "iceland"
    ],
    [
      "indonesia",
      "siam"
    ],
    [
      "middle-east",
      "southern-europe"
    ],
    [
      "middle-east",
      "ukraine"
    ],
    [
      "north-africa",
      "southern-europe"
    ],
    [
      "north-africa",
      "western-europe"
    ],
    [
      "ukraine",
      "ural"
    ]
  ],
  "checks": {
    "uniqueTerritories": 42,
    "uniqueUndirectedEdges": 83,
    "totalDegree": 166,
    "connected": true,
    "seaRoutes": 24,
    "intercontinentalEdges": 14,
    "continentInternalEdges": {
      "north-america": 16,
      "south-america": 5,
      "europe": 12,
      "africa": 9,
      "asia": 22,
      "australia": 5
    }
  }
} as const;
