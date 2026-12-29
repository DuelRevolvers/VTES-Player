# Card status by set

> **Generated 2026-12-29 from `data/vtes-raw.json` and `src/cards/registry.json`** by
> the script in this doc's footer. Re-run it rather than editing the numbers.
> A card printed in several sets is counted in each of them; the totals row
> counts unique cards.

## States

- **Built** — in the registry and `supported`: it does everything it prints
  (`tests/cards/no-partial-cards.test.ts`). Playable now.
- **Whole, no build** — a V5 crypt card printing no ability. In the pool and
  whole; there is nothing to build. "In pool %" is Built + this column.
- **Planned** — not in the pool yet. Which wave of `docs/pool-widening-design.md`
  will take it:
  - **T1** — library, no discipline (§6 tranche 1, in progress, ~1,100 left).
  - **T2** — library, only disciplines the V5 crypt already has (§6 tranche 2).
  - **T3** — library needing a legacy discipline (§6 tranche 3).
  - **§7 gate** — legacy vampire printing no ability. Already whole; enters
    the pool the moment the owner opens its group in
    `config/crypt-groups.json` (the crypt stays V5-only until then).
  - **§7 build** — legacy vampire printing an ability with no
    implementation. Clan-by-clan waves after the library.
- **Imbued** — a different card type (life, conviction, powers) the engine
  has no model for. Out of scope; no wave is planned.
- **Hand play** — not built, but dealt at an **Any card** table, where the
  engine checks what it can and the player applies the effect by hand
  (`docs/hand-play-design.md`). Counted by the same verdict the Any card
  chooser uses. It overlaps the planned buckets: a hand-play card is still
  waiting for its wave. In the precon tables it counts card COPIES, as
  Implemented % does.
- The **V5 product line** (`config/v5-sets.json`) is marked ★ — 100% in pool.

## By set

| Set                                      | Cards | Built |  Built % | Whole, no build | In pool % | Hand play |   T1 |   T2 |   T3 | §7 gate | §7 build | Imbued |
| ---------------------------------------- | ----: | ----: | -------: | --------------: | --------: | --------: | ---: | ---: | ---: | ------: | -------: | -----: |
| Jyhad (1994)                             |   437 |   278 |  **64%** |               0 |       64% |       114 |   38 |   10 |    0 |      54 |       57 |      0 |
| Vampire: The Eternal Struggle (1995)     |   436 |   277 |  **64%** |               0 |       64% |       114 |   39 |    9 |    0 |      54 |       57 |      0 |
| Dark Sovereigns (1995)                   |   173 |    70 |  **40%** |               0 |       40% |        53 |   40 |    2 |   18 |      11 |       32 |      0 |
| 1996 Promo (1996)                        |     2 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       1 |        1 |      0 |
| Ancient Hearts (1996)                    |   179 |    67 |  **37%** |               4 |       40% |        43 |   32 |    6 |   23 |      12 |       35 |      0 |
| Sabbat (1996)                            |   410 |   286 |  **70%** |              42 |       80% |        40 |   37 |   12 |    7 |       6 |       20 |      0 |
| Sabbat War (2000)                        |   437 |   331 |  **76%** |              35 |       84% |        32 |   31 |    8 |   10 |       5 |       17 |      0 |
| Final Nights promo (2001)                |     3 |     1 |  **33%** |               0 |       33% |         2 |    0 |    0 |    0 |       0 |        2 |      0 |
| Final Nights (2001)                      |   386 |   164 |  **42%** |               1 |       43% |       114 |   33 |    9 |   77 |      21 |       81 |      0 |
| Bloodlines promo (2001)                  |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       0 |        1 |      0 |
| Bloodlines (2001)                        |   196 |    15 |   **8%** |               0 |        8% |        82 |   30 |    5 |   83 |       4 |       59 |      0 |
| Winter 2002 Storyline promo (2002)       |     1 |     0 |   **0%** |               0 |        0% |         0 |    1 |    0 |    0 |       0 |        0 |      0 |
| Camarilla Edition promo (2002)           |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Sabbat War promo (2002)                  |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Camarilla Edition (2002)                 |   547 |   358 |  **65%** |              37 |       72% |        83 |   45 |   11 |    3 |       9 |       84 |      0 |
| Fall 2002 Storyline promo (2002)         |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2003 Tournament promo (2002)             |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Anarchs promo (2003)                     |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Anarchs (2003)                           |   260 |   175 |  **67%** |              20 |       75% |        31 |   30 |    1 |    0 |       1 |       33 |      0 |
| Summer 2003 Storyline promo (2003)       |     2 |     0 |   **0%** |               0 |        0% |         0 |    1 |    0 |    0 |       0 |        1 |      0 |
| Black Hand promo (2003)                  |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Black Hand (2003)                        |   286 |   174 |  **61%** |              24 |       69% |        43 |   34 |   13 |    6 |       3 |       32 |      0 |
| Prophecies league promo (2004)           |     2 |     1 |  **50%** |               0 |       50% |         0 |    1 |    0 |    0 |       0 |        0 |      0 |
| 2004 promo (2004)                        |     3 |     1 |  **33%** |               0 |       33% |         2 |    0 |    0 |    0 |       0 |        2 |      0 |
| Gehenna promo (2004)                     |     1 |     0 |   **0%** |               0 |        0% |         0 |    1 |    0 |    0 |       0 |        0 |      0 |
| Gehenna (2004)                           |   150 |    62 |  **41%** |               6 |       45% |        42 |   31 |    2 |   13 |       0 |       36 |      0 |
| Fall 2004 Storyline promo (2004)         |     2 |     1 |  **50%** |               0 |       50% |         0 |    0 |    0 |    0 |       0 |        1 |      0 |
| Tenth Anniversary (2004)                 |   190 |    18 |   **9%** |               1 |       10% |       125 |   30 |    3 |    4 |      59 |       75 |      0 |
| Kindred Most Wanted promo (2005)         |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2005 Tournament promo (2005)             |     2 |     0 |   **0%** |               0 |        0% |         1 |    2 |    0 |    0 |       0 |        0 |      0 |
| Kindred Most Wanted (2005)               |   314 |   193 |  **61%** |              15 |       66% |        38 |   27 |    6 |   34 |       3 |       36 |      0 |
| Legacies of Blood promo (2005)           |     2 |     0 |   **0%** |               0 |        0% |         0 |    0 |    0 |    0 |       0 |        2 |      0 |
| 2005 Storyline promo (2005)              |     3 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       0 |        3 |      0 |
| Legacies of Blood (2005)                 |   461 |   179 |  **39%** |              21 |       43% |        91 |   85 |    1 |  113 |       3 |       59 |      0 |
| 2006 Tournament promo (2006)             |     7 |     3 |  **43%** |               0 |       43% |         2 |    2 |    1 |    0 |       0 |        1 |      0 |
| Nights of Reckoning (2006)               |    60 |     0 |   **0%** |               0 |        0% |         0 |   14 |    0 |   26 |       0 |        0 |     20 |
| 2006 Championship promo (2006)           |     1 |     0 |   **0%** |               0 |        0% |         0 |    0 |    0 |    0 |       0 |        1 |      0 |
| Third Edition promo (2006)               |     2 |     2 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Third Edition (2006)                     |   537 |   371 |  **69%** |              40 |       77% |        59 |   41 |   10 |   11 |       8 |       56 |      0 |
| 2006 Storyline promo (2006)              |     1 |     0 |   **0%** |               0 |        0% |         0 |    0 |    0 |    0 |       0 |        1 |      0 |
| 2006 EC Tournament promo (2006)          |     1 |     0 |   **0%** |               0 |        0% |         0 |    1 |    0 |    0 |       0 |        0 |      0 |
| Sword of Caine promo (2007)              |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       0 |        1 |      0 |
| Sword of Caine (2007)                    |    60 |    13 |  **22%** |               0 |       22% |        21 |   22 |    4 |    2 |       0 |       19 |      0 |
| 2007 Promo (2007)                        |     1 |     0 |   **0%** |               0 |        0% |         1 |    1 |    0 |    0 |       0 |        0 |      0 |
| Lords of the Night (2007)                |   295 |   116 |  **39%** |               4 |       41% |        89 |   38 |   17 |   60 |      12 |       48 |      0 |
| 2008 Tournament promo (2008)             |    16 |     6 |  **38%** |               0 |       38% |         1 |    8 |    1 |    0 |       0 |        1 |      0 |
| Blood Shadowed Court (2008)              |   100 |    17 |  **17%** |              35 |       52% |        37 |    0 |    0 |    0 |       0 |       48 |      0 |
| Twilight Rebellion (2008)                |    60 |    13 |  **22%** |               3 |       27% |        14 |   17 |    0 |   10 |       0 |       17 |      0 |
| 2008 Storyline promo (2008)              |     2 |     0 |   **0%** |               0 |        0% |         0 |    2 |    0 |    0 |       0 |        0 |      0 |
| Keepers of Tradition (2008)              |   457 |   290 |  **63%** |              18 |       67% |        73 |   54 |   20 |    3 |       8 |       64 |      0 |
| 2009 Tournament / Storyline promo (2009) |    13 |     2 |  **15%** |               0 |       15% |         3 |    9 |    0 |    0 |       0 |        2 |      0 |
| Ebony Kingdom (2009)                     |    62 |     1 |   **2%** |               5 |       10% |        15 |   31 |    5 |    5 |       1 |       14 |      0 |
| Heirs to the Blood (2010)                |   324 |   100 |  **31%** |               8 |       33% |        94 |   58 |    6 |   73 |      11 |       68 |      0 |
| 2010 Storyline promo (2010)              |     5 |     0 |   **0%** |               0 |        0% |         1 |    3 |    0 |    0 |       0 |        2 |      0 |
| Danse Macabre (2013)                     |    34 |     5 |  **15%** |               1 |       18% |        18 |    5 |    3 |    1 |       3 |       16 |      0 |
| The Unaligned (2014)                     |    76 |     9 |  **12%** |               0 |       12% |        48 |    7 |    0 |   10 |      11 |       39 |      0 |
| 2015 Storyline Rewards (2015)            |    13 |     0 |   **0%** |               0 |        0% |         7 |    1 |    0 |    0 |       0 |       12 |      0 |
| Anarch Unbound (2016)                    |    42 |     6 |  **14%** |               2 |       19% |        20 |    5 |    2 |    6 |       2 |       19 |      0 |
| Anthology (2017)                         |    65 |    14 |  **22%** |               2 |       25% |        37 |    7 |    1 |    2 |      11 |       28 |      0 |
| Keepers of Tradition Reprint (2018)      |   166 |    56 |  **34%** |              19 |       45% |        57 |   10 |    7 |    2 |       8 |       64 |      0 |
| Lost Kindred (2018)                      |    41 |     3 |   **7%** |               0 |        7% |        23 |    8 |    0 |    7 |       2 |       21 |      0 |
| Heirs to the Blood Reprint (2018)        |   134 |     7 |   **5%** |               0 |        5% |        63 |   30 |    0 |   40 |       4 |       53 |      0 |
| 2018 Humble Bundle (2018)                |     5 |     0 |   **0%** |               0 |        0% |         3 |    0 |    0 |    0 |       0 |        5 |      0 |
| Sabbat Preconstructed (2019)             |   125 |   110 |  **88%** |              15 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2019 Promo Pack 1 (2019)                 |    11 |     0 |   **0%** |               0 |        0% |         5 |    0 |    0 |    0 |       0 |       11 |      0 |
| 2019 SAC Promo (2019)                    |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       1 |        0 |      0 |
| 2019 Promo (2019)                        |     1 |     0 |   **0%** |               0 |        0% |         0 |    0 |    0 |    1 |       0 |        0 |      0 |
| 2019 NAC Promo (2019)                    |     1 |     0 |   **0%** |               1 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2019 Grand Prix Promo (2019)             |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2019 DriveThruCards Promo (2019)         |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       0 |        1 |      0 |
| Twenty-Fifth Anniversary (2019)          |    61 |    47 |  **77%** |               0 |       77% |         5 |    7 |    1 |    2 |       0 |        4 |      0 |
| 2019 EC Promo (2019)                     |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       1 |        0 |      0 |
| First Blood (2019)                       |   109 |   102 |  **94%** |               7 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2019 AC Promo (2019)                     |     1 |     0 |   **0%** |               1 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2019 ACC Promo (2019)                    |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       1 |        0 |      0 |
| 2020 GP Promo (2019)                     |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2020 Promo Pack 2 (2020)                 |    11 |     3 |  **27%** |               2 |       45% |         5 |    1 |    0 |    1 |       3 |        1 |      0 |
| V5 Polish Edition promo (2020)           |     1 |     0 |   **0%** |               0 |        0% |         0 |    0 |    0 |    0 |       0 |        1 |      0 |
| ★ Fifth Edition (2020)                   |   191 |   144 |  **75%** |              47 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2021 Resellers Promo (2021)              |     1 |     0 |   **0%** |               0 |        0% |         0 |    0 |    0 |    0 |       0 |        1 |      0 |
| 2021 Mind’s Eye Theatre Promo (2021)     |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       0 |        1 |      0 |
| 2021 Kickstarter Promo (2021)            |     7 |     2 |  **29%** |               0 |       29% |         2 |    2 |    0 |    0 |       1 |        2 |      0 |
| 2021 Promo Pack 3 (2021)                 |    11 |     3 |  **27%** |               0 |       27% |         4 |    3 |    0 |    0 |       0 |        5 |      0 |
| 2021 SAC Promo (2021)                    |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| ★ Fifth Edition (Anarch) (2021)          |   135 |   106 |  **79%** |              29 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| ★ New Blood (2022)                       |   130 |   114 |  **88%** |              16 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2022 European GP Promo (2022)            |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       0 |        1 |      0 |
| ★ New Blood II (2022)                    |   119 |   106 |  **89%** |              13 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Fall of London (2022)                    |    30 |     1 |   **3%** |               0 |        3% |        14 |    9 |    0 |    0 |       0 |       20 |      0 |
| 2022 Promo (2022)                        |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2022 Fee Stake Promo (2022)              |     3 |     3 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2022 EC Promo (2022)                     |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       0 |        1 |      0 |
| 2023 Spanish National Promo (2023)       |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2023 War of the Ages Promo (2023)        |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       0 |        1 |      0 |
| 2023 Belgian Championship Promo (2023)   |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2023 Chapters Promo (2023)               |     1 |     0 |   **0%** |               0 |        0% |         1 |    0 |    0 |    0 |       0 |        1 |      0 |
| 2023 Andalusian Open Promo (2023)        |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Echoes of Gehenna (2023)                 |    30 |    16 |  **53%** |               0 |       53% |         5 |    9 |    0 |    0 |       1 |        4 |      0 |
| Shadows of Berlin (2023)                 |     9 |     3 |  **33%** |               1 |       44% |         4 |    1 |    0 |    0 |       1 |        3 |      0 |
| Promo (2023)                             |    24 |     9 |  **38%** |               0 |       38% |         7 |    5 |    3 |    2 |       1 |        4 |      0 |
| 2023 Ropecon Promo (2023)                |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2023 Zaragosa Promo (2023)               |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2023 Mineiro Promo (2023)                |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| ★ Fifth Edition (Companion) (2024)       |   115 |   103 |  **90%** |              12 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Thirtieth Anniversary (2024)             |    55 |    35 |  **64%** |               0 |       64% |        12 |    4 |    2 |    0 |       2 |       12 |      0 |
| ★ New Blood III (2025)                   |   131 |   123 |  **94%** |               8 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2025 CC Promo (2025)                     |     2 |     2 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| ★ Sabbat V5 (2025)                       |   146 |   124 |  **85%** |              22 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| 2025 European GP Promo (2025)            |     1 |     1 | **100%** |               0 |      100% |         0 |    0 |    0 |    0 |       0 |        0 |      0 |
| Print on Demand                          |   943 |   189 |  **20%** |              49 |       25% |       343 |  119 |    3 |  251 |      39 |      293 |      0 |
| **All unique cards**                     |  4149 |  1518 |  **37%** |             336 |       45% |      1118 |  632 |  101 |  424 |     168 |      950 |     20 |

## Totals

|                                                                            |    Cards |    % |
| -------------------------------------------------------------------------- | -------: | ---: |
| Built                                                                      |     1518 |  37% |
| Whole, no build (V5 crypt)                                                 |      336 |   8% |
| Planned T1 (library, no discipline)                                        |      632 |  15% |
| Planned T2 (library, pool disciplines)                                     |      101 |   2% |
| Planned T3 (library, legacy discipline)                                    |      424 |  10% |
| Planned §7 gate (legacy vampire, whole)                                    |      168 |   4% |
| Planned §7 build (legacy vampire, ability)                                 |      950 |  23% |
| Imbued (out of scope)                                                      |       20 |   0% |
| **Total**                                                                  | **4149** | 100% |
| Hand play (not built, dealt at Any card tables; overlaps the planned rows) |     1118 |  27% |

Nothing is cut or blocked: every card not yet built is in one of the five
planned buckets, except the Imbued. No date is attached to a bucket — waves land on the owner's
"onto the next", in the order T1 → T2 → T3 → §7.

## Precon decks

The 73 preconstructed decks the registry derives from the KRCG
snapshot. **Implemented %** counts CARD COPIES whose card is in the pool and
built. **Playable as printed** is the deck importer's own verdict: a crypt of
12+, a library of 60–90, one crypt group or two
consecutive (p. 4, p. 14), and nothing unimplemented.

**They are different questions.** A deck can be 100% implemented and still not
be a legal deck on its own — which is exactly what the New Blood starters are:
half decks, sold in pairs, and not a defect in the pool.

| Deck                              | Set                       | Crypt | Library | Implemented % | Hand play | Playable as printed | Why not                       |
| --------------------------------- | ------------------------- | ----: | ------: | ------------: | --------: | ------------------- | ----------------------------- |
| Hecata                            | Fifth Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Lasombra                          | Fifth Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Malkavian                         | Fifth Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Nosferatu                         | Fifth Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Toreador                          | Fifth Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Tremere                           | Fifth Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Ventrue                           | Fifth Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Banu Haqim                        | Fifth Edition (Anarch)    |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Brujah                            | Fifth Edition (Anarch)    |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Gangrel                           | Fifth Edition (Anarch)    |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Ministry                          | Fifth Edition (Anarch)    |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Ravnos                            | Fifth Edition (Companion) |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Salubri                           | Fifth Edition (Companion) |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Tzimisce                          | Fifth Edition (Companion) |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Malkavian                         | New Blood                 |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Nosferatu                         | New Blood                 |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Toreador                          | New Blood                 |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Tremere                           | New Blood                 |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Ventrue                           | New Blood                 |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Banu Haqim                        | New Blood II              |     6 |      48 |      **100%** |         0 | no                  | crypt 6 < 12; library 48 < 60 |
| Brujah                            | New Blood II              |     6 |      48 |      **100%** |         0 | no                  | crypt 6 < 12; library 48 < 60 |
| Gangrel                           | New Blood II              |     6 |      48 |      **100%** |         0 | no                  | crypt 6 < 12; library 48 < 60 |
| Ministry                          | New Blood II              |     6 |      48 |      **100%** |         0 | no                  | crypt 6 < 12; library 48 < 60 |
| Hecata                            | New Blood III             |     6 |      48 |      **100%** |         0 | no                  | crypt 6 < 12; library 48 < 60 |
| Lasombra                          | New Blood III             |     6 |      48 |      **100%** |         0 | no                  | crypt 6 < 12; library 48 < 60 |
| Ravnos                            | New Blood III             |     6 |      48 |      **100%** |         0 | no                  | crypt 6 < 12; library 48 < 60 |
| Salubri                           | New Blood III             |     6 |      48 |      **100%** |         0 | no                  | crypt 6 < 12; library 48 < 60 |
| Tzimisce                          | New Blood III             |     6 |      48 |      **100%** |         0 | no                  | crypt 6 < 12; library 48 < 60 |
| Path of Caine                     | Sabbat V5                 |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Path of Cathari                   | Sabbat V5                 |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Path of Death                     | Sabbat V5                 |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Path of Power and the Inner Voice | Sabbat V5                 |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Anarch Barons                     | Anarchs                   |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Anarch Gang                       | Anarchs                   |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Gangrel                           | Anarchs                   |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Malkavian antitribu               | Black Hand                |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Nosferatu antitribu               | Black Hand                |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Toreador antitribu                | Black Hand                |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Tremere antitribu                 | Black Hand                |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Brujah                            | Camarilla Edition         |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Malkavian                         | First Blood               |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Nosferatu                         | First Blood               |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Toreador                          | First Blood               |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Tremere                           | First Blood               |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Ventrue                           | First Blood               |     6 |      49 |      **100%** |         0 | no                  | crypt 6 < 12; library 49 < 60 |
| Kiasyd                            | Heirs to the Blood        |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Brujah                            | Keepers of Tradition      |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Malkavian                         | Keepers of Tradition      |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Toreador                          | Keepers of Tradition      |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Ventrue                           | Keepers of Tradition      |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Alastors                          | Kindred Most Wanted       |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Anathema                          | Kindred Most Wanted       |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Gangrel antitribu                 | Kindred Most Wanted       |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Akunanse                          | Legacies of Blood         |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Guruhi                            | Legacies of Blood         |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Ishtarri                          | Legacies of Blood         |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Osebo                             | Legacies of Blood         |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Den of Fiends                     | Sabbat Preconstructed     |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Libertine Ball                    | Sabbat Preconstructed     |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Pact with Nephandi                | Sabbat Preconstructed     |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Parliament of Shadows             | Sabbat Preconstructed     |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Brujah antitribu                  | Sabbat War                |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Lasombra                          | Sabbat War                |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Tzimisce                          | Sabbat War                |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Ventrue antitribu                 | Sabbat War                |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Brujah antitribu                  | Third Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Malkavian antitribu               | Third Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Starter Kit Brujah antitribu      | Third Edition             |     6 |      44 |      **100%** |         0 | no                  | crypt 6 < 12; library 44 < 60 |
| Starter Kit Malkavian antitribu   | Third Edition             |     5 |      43 |      **100%** |         0 | no                  | crypt 5 < 12; library 43 < 60 |
| Starter Kit Tremere antitribu     | Third Edition             |     6 |      44 |      **100%** |         0 | no                  | crypt 6 < 12; library 44 < 60 |
| Starter Kit Tzimisce              | Third Edition             |     6 |      44 |      **100%** |         0 | no                  | crypt 6 < 12; library 44 < 60 |
| Tremere antitribu                 | Third Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |
| Tzimisce                          | Third Edition             |    12 |      77 |      **100%** |         0 | yes                 | —                             |

**50 of 73 playable as printed**, and **73 of
73 at 100% implemented**. Every card in every precon is a V5 card, so this
table moves only if the V5 pool does — the library waves of §6 widen the pool
AROUND these decks, not inside them.

## Precon decks outside V5

The 49 preconstructed decks the rest of the KRCG snapshot ships.
**A deck here reaches the precon chooser only at 100%**: `build-registry.mts`
adds a legacy precon to the registry when every card in it is implemented
(owner ruling 2026-11-08), so a half-built one never reaches the WHOLE-cards
chooser. At an **Any card** table a half-built deck is offered when hand play can
carry every unbuilt card in it, and the rest are listed greyed out
(`hand-play-design.md` §11). This
table is a REPORT — it admits nothing and changes no config. It is here to answer one question the V5 table cannot:
**how far is the pool from dealing a real legacy deck?**

**Implemented %** is the same rule as above — card copies whose card is in the
registry and built — so it rises only as the §6 library waves land. A deck at
40% is 40% of its CARD COPIES, not of its distinct cards; the commonest cards
in VTES are the ones already built.

**"Legal shape" is NOT the V5 table's "playable as printed".** That verdict
also requires nothing unimplemented, and by that rule every row here would
read "no" and the column would say nothing. This one asks the deck-legality
question ALONE — a crypt of 12+, a library of 60–90, one crypt group or
two consecutive (p. 4, p. 14) — and leaves implementation to the column beside
it. A deck needs BOTH columns before it can be dealt.

Two decks are left out on purpose, at the owner's word (2026-09-15):

- **Not decks.** Several `precon` entries in the snapshot are bundles, tins or
  print-on-demand singles lists rather than preconstructed decks —
  2018 Humble Bundle, Anthology, Heirs to the Blood Reprint, Keepers of Tradition Reprint, Print on Demand, Tenth Anniversary, The Unaligned. Tenth Anniversary's tins are 100 distinct cards
  at one copy each and Print on Demand is 943: a list with one copy of
  everything is not a deck list.
- **Originals of re-releases.** Where the same clan deck exists as an original
  and as a later re-release, the **re-release is listed and the original
  dropped**. Only two products qualify, confirmed by release date rather than
  by memory: **Camarilla Edition (2002) → First Blood (2019)** and
  **Final Nights (2001) → Lords of the Night (2007)**. Camarilla Edition's
  *Brujah* has no First Blood counterpart, so it is not the original OF
  anything and stays.

| Deck                            | Set                   | Year | Crypt | Library | Implemented % | Hand play | Legal shape | Why not                       |
| ------------------------------- | --------------------- | ---: | ----: | ------: | ------------: | --------: | ----------- | ----------------------------- |
| Brujah antitribu                | Sabbat War            | 2000 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Lasombra                        | Sabbat War            | 2000 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Tzimisce                        | Sabbat War            | 2000 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Ventrue antitribu               | Sabbat War            | 2000 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Brujah                          | Camarilla Edition     | 2002 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Anarch Barons                   | Anarchs               | 2003 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Anarch Gang                     | Anarchs               | 2003 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Gangrel                         | Anarchs               | 2003 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Malkavian antitribu             | Black Hand            | 2003 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Nosferatu antitribu             | Black Hand            | 2003 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Toreador antitribu              | Black Hand            | 2003 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Tremere antitribu               | Black Hand            | 2003 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Alastors                        | Kindred Most Wanted   | 2005 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Anathema                        | Kindred Most Wanted   | 2005 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Baali                           | Kindred Most Wanted   | 2005 |    12 |      77 |       **52%** |        19 | yes         | —                             |
| Gangrel antitribu               | Kindred Most Wanted   | 2005 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Akunanse                        | Legacies of Blood     | 2005 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Guruhi                          | Legacies of Blood     | 2005 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Ishtarri                        | Legacies of Blood     | 2005 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Osebo                           | Legacies of Blood     | 2005 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Brujah antitribu                | Third Edition         | 2006 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Malkavian antitribu             | Third Edition         | 2006 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Starter Kit Brujah antitribu    | Third Edition         | 2006 |     6 |      44 |      **100%** |         0 | no          | crypt 6 < 12; library 44 < 60 |
| Starter Kit Malkavian antitribu | Third Edition         | 2006 |     5 |      43 |      **100%** |         0 | no          | crypt 5 < 12; library 43 < 60 |
| Starter Kit Tremere antitribu   | Third Edition         | 2006 |     6 |      44 |      **100%** |         0 | no          | crypt 6 < 12; library 44 < 60 |
| Starter Kit Tzimisce            | Third Edition         | 2006 |     6 |      44 |      **100%** |         0 | no          | crypt 6 < 12; library 44 < 60 |
| Tremere antitribu               | Third Edition         | 2006 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Tzimisce                        | Third Edition         | 2006 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Assamite                        | Lords of the Night    | 2007 |    12 |      77 |       **37%** |        25 | yes         | —                             |
| Followers of Set                | Lords of the Night    | 2007 |    12 |      77 |       **43%** |        23 | yes         | —                             |
| Giovanni                        | Lords of the Night    | 2007 |    12 |      77 |       **57%** |        21 | yes         | —                             |
| Ravnos                          | Lords of the Night    | 2007 |    12 |      77 |       **52%** |        23 | yes         | —                             |
| Brujah                          | Keepers of Tradition  | 2008 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Malkavian                       | Keepers of Tradition  | 2008 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Toreador                        | Keepers of Tradition  | 2008 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Ventrue                         | Keepers of Tradition  | 2008 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Gargoyles                       | Heirs to the Blood    | 2010 |    12 |      77 |       **54%** |        13 | yes         | —                             |
| Kiasyd                          | Heirs to the Blood    | 2010 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Salubri antitribu               | Heirs to the Blood    | 2010 |    12 |      77 |       **66%** |        15 | yes         | —                             |
| Samedi                          | Heirs to the Blood    | 2010 |    12 |      77 |       **57%** |        22 | yes         | —                             |
| Den of Fiends                   | Sabbat Preconstructed | 2019 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Libertine Ball                  | Sabbat Preconstructed | 2019 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Pact with Nephandi              | Sabbat Preconstructed | 2019 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Parliament of Shadows           | Sabbat Preconstructed | 2019 |    12 |      77 |      **100%** |         0 | yes         | —                             |
| Malkavian                       | First Blood           | 2019 |     6 |      49 |      **100%** |         0 | no          | crypt 6 < 12; library 49 < 60 |
| Nosferatu                       | First Blood           | 2019 |     6 |      49 |      **100%** |         0 | no          | crypt 6 < 12; library 49 < 60 |
| Toreador                        | First Blood           | 2019 |     6 |      49 |      **100%** |         0 | no          | crypt 6 < 12; library 49 < 60 |
| Tremere                         | First Blood           | 2019 |     6 |      49 |      **100%** |         0 | no          | crypt 6 < 12; library 49 < 60 |
| Ventrue                         | First Blood           | 2019 |     6 |      49 |      **100%** |         0 | no          | crypt 6 < 12; library 49 < 60 |

**40 of 49 are a legal deck shape.** The 9 that are not are half decks
by design, exactly as the New Blood starters are: First Blood's five are
6 crypt / 49 library and Third Edition's four Starter Kits are smaller again.
That is a fact about the product, not a defect in the pool.

## Regenerating

```
node scripts/card-status-by-set.cjs > docs/card-status-by-set.md
```
