/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/abhaya.json`.
 */
export type Abhaya = {
  "address": "VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK",
  "metadata": {
    "name": "abhaya",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Created with Anchor"
  },
  "instructions": [
    {
      "name": "cancelAll",
      "discriminator": [
        98,
        191,
        75,
        220,
        115,
        40,
        71,
        237
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "user"
          ]
        },
        {
          "name": "user",
          "writable": true
        },
        {
          "name": "market",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "cancelOrder",
      "discriminator": [
        95,
        129,
        237,
        240,
        8,
        49,
        223,
        132
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "user"
          ]
        },
        {
          "name": "user",
          "writable": true
        },
        {
          "name": "market",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "orderId",
          "type": "u64"
        },
        {
          "name": "clientOrderId",
          "type": "u64"
        }
      ]
    },
    {
      "name": "claim",
      "docs": [
        "Permissionless crank: pay out a settled leg."
      ],
      "discriminator": [
        62,
        198,
        214,
        193,
        213,
        159,
        108,
        210
      ],
      "accounts": [
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "user",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "closeMarket",
      "docs": [
        "Keeper: close a settled outcome market with no holders; rent to `rent_receiver`."
      ],
      "discriminator": [
        88,
        154,
        248,
        186,
        48,
        14,
        123,
        244
      ],
      "accounts": [
        {
          "name": "keeper",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "rentReceiver",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "crankFunding",
      "discriminator": [
        83,
        30,
        120,
        80,
        177,
        60,
        27,
        119
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "oracle"
        }
      ],
      "args": []
    },
    {
      "name": "deposit",
      "discriminator": [
        242,
        35,
        198,
        137,
        82,
        225,
        242,
        182
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "user"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "user",
          "writable": true
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amountE6",
          "type": "u64"
        }
      ]
    },
    {
      "name": "faucet",
      "docs": [
        "DEVNET ONLY: mint mock USDC (≤ 10_000 per call) to the owner's ATA."
      ],
      "discriminator": [
        0,
        98,
        59,
        30,
        144,
        142,
        113,
        12
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  100,
                  99,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "usdcMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amountE6",
          "type": "u64"
        }
      ]
    },
    {
      "name": "fundInsurance",
      "docs": [
        "Anyone: add USDC to the insurance fund."
      ],
      "discriminator": [
        58,
        216,
        37,
        162,
        201,
        50,
        20,
        66
      ],
      "accounts": [
        {
          "name": "funder",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "funderUsdc",
          "writable": true
        },
        {
          "name": "insurance",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  110,
                  115,
                  117,
                  114,
                  97,
                  110,
                  99,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amountE6",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initConfig",
      "docs": [
        "Create Config, the mock USDC mint (devnet), the vault and the insurance fund."
      ],
      "discriminator": [
        23,
        235,
        115,
        232,
        168,
        96,
        1,
        231
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true
        },
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint",
          "docs": [
            "Mock USDC (devnet). Mint authority = Config PDA."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  100,
                  99,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "insurance",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  110,
                  115,
                  117,
                  114,
                  97,
                  110,
                  99,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "initConfigArgs"
            }
          }
        }
      ]
    },
    {
      "name": "initMarket",
      "docs": [
        "Keeper: create a perp (side 0) or outcome (side 1 above / 2 below) market."
      ],
      "discriminator": [
        33,
        253,
        15,
        116,
        89,
        25,
        127,
        236
      ],
      "accounts": [
        {
          "name": "keeper",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "initMarketArgs"
            }
          }
        }
      ]
    },
    {
      "name": "initReplayOracle",
      "discriminator": [
        27,
        219,
        52,
        69,
        151,
        116,
        200,
        99
      ],
      "accounts": [
        {
          "name": "replayAuthority",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "replayOracle",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  112,
                  108,
                  97,
                  121,
                  95,
                  111,
                  114,
                  97,
                  99,
                  108,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initUser",
      "discriminator": [
        14,
        51,
        68,
        159,
        237,
        78,
        158,
        102
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "user",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "arg",
                "path": "subId"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "subId",
          "type": "u16"
        },
        {
          "name": "replay",
          "type": "bool"
        }
      ]
    },
    {
      "name": "liquidate",
      "discriminator": [
        223,
        179,
        226,
        125,
        48,
        46,
        39,
        74
      ],
      "accounts": [
        {
          "name": "liquidatorOwner",
          "docs": [
            "Owner of the liquidator sub-account."
          ],
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "liquidator",
          "writable": true
        },
        {
          "name": "target",
          "writable": true
        },
        {
          "name": "perpMarket",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "insurance",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  110,
                  115,
                  117,
                  114,
                  97,
                  110,
                  99,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "maxLots",
          "type": "u64"
        }
      ]
    },
    {
      "name": "pauseMarket",
      "docs": [
        "Admin: pause a market, only if its oracle has been stale > 30 min."
      ],
      "discriminator": [
        216,
        238,
        4,
        164,
        65,
        11,
        162,
        91
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "oracle"
        }
      ],
      "args": []
    },
    {
      "name": "placeOrder",
      "discriminator": [
        51,
        194,
        155,
        175,
        109,
        130,
        96,
        106
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "user"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "user",
          "writable": true
        },
        {
          "name": "market",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "orderArgs"
            }
          }
        }
      ]
    },
    {
      "name": "placeOrders",
      "discriminator": [
        60,
        63,
        50,
        123,
        12,
        197,
        60,
        190
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "user"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "user",
          "writable": true
        },
        {
          "name": "market",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "orders",
          "type": {
            "vec": {
              "defined": {
                "name": "orderArgs"
              }
            }
          }
        }
      ]
    },
    {
      "name": "placeProtected",
      "docs": [
        "Atomic perp + protection in one instruction and one margin check."
      ],
      "discriminator": [
        19,
        143,
        58,
        25,
        202,
        139,
        132,
        98
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "user"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "user",
          "writable": true
        },
        {
          "name": "perpMarket",
          "writable": true
        },
        {
          "name": "outcomeMarket",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "perp",
          "type": {
            "defined": {
              "name": "orderArgs"
            }
          }
        },
        {
          "name": "outcome",
          "type": {
            "defined": {
              "name": "orderArgs"
            }
          }
        }
      ]
    },
    {
      "name": "pushReplayPrice",
      "discriminator": [
        0,
        206,
        127,
        52,
        201,
        121,
        183,
        23
      ],
      "accounts": [
        {
          "name": "replayAuthority",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "replayOracle",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  112,
                  108,
                  97,
                  121,
                  95,
                  111,
                  114,
                  97,
                  99,
                  108,
                  101
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "replayPriceArgs"
            }
          }
        },
        {
          "name": "reset",
          "type": "bool"
        }
      ]
    },
    {
      "name": "readOracle",
      "docs": [
        "Read SOL/USD and BTC/USD Pyth prices (Full verification, max age) and log them."
      ],
      "discriminator": [
        85,
        207,
        64,
        8,
        80,
        154,
        244,
        212
      ],
      "accounts": [
        {
          "name": "solPrice"
        },
        {
          "name": "btcPrice"
        }
      ],
      "args": [
        {
          "name": "maxAgeSec",
          "type": "u64"
        }
      ]
    },
    {
      "name": "resumeMarket",
      "discriminator": [
        198,
        120,
        104,
        87,
        44,
        103,
        108,
        143
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "oracle"
        }
      ],
      "args": []
    },
    {
      "name": "rollProtection",
      "docs": [
        "Keeper: roll expiring protection for opted-in users (stretch goal)."
      ],
      "discriminator": [
        223,
        243,
        153,
        67,
        236,
        67,
        87,
        132
      ],
      "accounts": [
        {
          "name": "keeper",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "user",
          "writable": true
        },
        {
          "name": "oldMarket",
          "writable": true
        },
        {
          "name": "newMarket",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "rollArgs"
            }
          }
        }
      ]
    },
    {
      "name": "setAsset",
      "docs": [
        "Configure an asset (oracle, risk params). Builds the scenario grid on-chain."
      ],
      "discriminator": [
        243,
        216,
        48,
        30,
        63,
        58,
        91,
        239
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "oracle"
        }
      ],
      "args": [
        {
          "name": "assetId",
          "type": "u8"
        },
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "assetParams"
            }
          }
        }
      ]
    },
    {
      "name": "setAutoRoll",
      "discriminator": [
        220,
        137,
        87,
        8,
        4,
        165,
        62,
        130
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "user"
          ]
        },
        {
          "name": "user",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "maxPremiumE6",
          "type": "u64"
        }
      ]
    },
    {
      "name": "setSigma",
      "docs": [
        "Keeper: update an asset's σ (annualised, bps)."
      ],
      "discriminator": [
        82,
        201,
        105,
        215,
        184,
        234,
        213,
        6
      ],
      "accounts": [
        {
          "name": "keeper",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "assetId",
          "type": "u8"
        },
        {
          "name": "sigmaBps",
          "type": "u32"
        }
      ]
    },
    {
      "name": "settleOutcome",
      "docs": [
        "Permissionless: settle with the first Full-verified Pyth update with publish_time >= T."
      ],
      "discriminator": [
        204,
        183,
        148,
        170,
        112,
        151,
        178,
        121
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "priceUpdate",
          "docs": [
            "Full-verified update for the market's feed with publish_time >= T."
          ]
        }
      ],
      "args": []
    },
    {
      "name": "settleReplayOutcome",
      "docs": [
        "Replay markets only: settle from the ReplayOracle once replay_ts >= T."
      ],
      "discriminator": [
        223,
        246,
        236,
        92,
        1,
        1,
        137,
        198
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "replayOracle",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  112,
                  108,
                  97,
                  121,
                  95,
                  111,
                  114,
                  97,
                  99,
                  108,
                  101
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "sweepFees",
      "docs": [
        "Permissionless: move taker fees from the vault to the insurance fund."
      ],
      "discriminator": [
        175,
        225,
        98,
        71,
        118,
        66,
        34,
        148
      ],
      "accounts": [
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "insurance",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  110,
                  115,
                  117,
                  114,
                  97,
                  110,
                  99,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "withdraw",
      "discriminator": [
        183,
        18,
        70,
        156,
        148,
        109,
        161,
        34
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "user"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "user",
          "writable": true
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amountE6",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "market",
      "discriminator": [
        219,
        190,
        213,
        55,
        0,
        227,
        198,
        154
      ]
    },
    {
      "name": "replayOracle",
      "discriminator": [
        58,
        142,
        250,
        45,
        223,
        111,
        248,
        124
      ]
    },
    {
      "name": "userAccount",
      "discriminator": [
        211,
        33,
        136,
        16,
        186,
        110,
        242,
        127
      ]
    }
  ],
  "events": [
    {
      "name": "claimed",
      "discriminator": [
        217,
        192,
        123,
        72,
        108,
        150,
        248,
        33
      ]
    },
    {
      "name": "deposited",
      "discriminator": [
        111,
        141,
        26,
        45,
        161,
        35,
        100,
        57
      ]
    },
    {
      "name": "fill",
      "discriminator": [
        78,
        225,
        199,
        154,
        86,
        219,
        224,
        169
      ]
    },
    {
      "name": "fundingUpdated",
      "discriminator": [
        206,
        76,
        89,
        81,
        126,
        37,
        255,
        224
      ]
    },
    {
      "name": "liquidated",
      "discriminator": [
        231,
        57,
        55,
        75,
        0,
        170,
        246,
        68
      ]
    },
    {
      "name": "oracleRead",
      "discriminator": [
        234,
        237,
        96,
        213,
        232,
        228,
        63,
        37
      ]
    },
    {
      "name": "orderCancelled",
      "discriminator": [
        108,
        56,
        128,
        68,
        168,
        113,
        168,
        239
      ]
    },
    {
      "name": "orderPlaced",
      "discriminator": [
        96,
        130,
        204,
        234,
        169,
        219,
        216,
        227
      ]
    },
    {
      "name": "protectedOpened",
      "discriminator": [
        141,
        23,
        132,
        74,
        179,
        171,
        108,
        242
      ]
    },
    {
      "name": "replayPriceUpdated",
      "discriminator": [
        37,
        122,
        48,
        125,
        75,
        109,
        176,
        63
      ]
    },
    {
      "name": "settled",
      "discriminator": [
        232,
        210,
        40,
        17,
        142,
        124,
        145,
        238
      ]
    },
    {
      "name": "withdrawn",
      "discriminator": [
        20,
        89,
        223,
        198,
        194,
        124,
        219,
        13
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "notImplemented",
      "msg": "Not implemented yet (interface-first build)"
    },
    {
      "code": 6001,
      "name": "unauthorized",
      "msg": "Signer is not allowed to do this"
    },
    {
      "code": 6002,
      "name": "badOracle",
      "msg": "Oracle price is stale, unverified, or for the wrong feed"
    },
    {
      "code": 6003,
      "name": "invalidParams",
      "msg": "Invalid parameters"
    },
    {
      "code": 6004,
      "name": "assetDisabled",
      "msg": "Asset is not configured or disabled"
    },
    {
      "code": 6005,
      "name": "marketNotActive",
      "msg": "Market is not active"
    },
    {
      "code": 6006,
      "name": "marketExpired",
      "msg": "Market has expired"
    },
    {
      "code": 6007,
      "name": "marketNotExpired",
      "msg": "Market has not expired yet"
    },
    {
      "code": 6008,
      "name": "alreadySettled",
      "msg": "Market is already settled"
    },
    {
      "code": 6009,
      "name": "notSettled",
      "msg": "Market is not settled"
    },
    {
      "code": 6010,
      "name": "badPrice",
      "msg": "Price is outside the allowed range or not on a tick"
    },
    {
      "code": 6011,
      "name": "badQty",
      "msg": "Quantity is zero or too large"
    },
    {
      "code": 6012,
      "name": "bookFull",
      "msg": "Order book side is full"
    },
    {
      "code": 6013,
      "name": "postOnlyWouldCross",
      "msg": "Post-only order would cross the book"
    },
    {
      "code": 6014,
      "name": "makerAccountMissing",
      "msg": "A maker UserAccount needed for matching was not passed"
    },
    {
      "code": 6015,
      "name": "missingMarginAccount",
      "msg": "A Market or oracle account needed for the margin check was not passed"
    },
    {
      "code": 6016,
      "name": "insufficientMargin",
      "msg": "Insufficient margin: equity below initial margin"
    },
    {
      "code": 6017,
      "name": "insufficientCollateral",
      "msg": "Insufficient free collateral"
    },
    {
      "code": 6018,
      "name": "legSlotsFull",
      "msg": "No free outcome position slot (max 8 per sub-account)"
    },
    {
      "code": 6019,
      "name": "replayMismatch",
      "msg": "Live and replay accounts/markets cannot be mixed"
    },
    {
      "code": 6020,
      "name": "notLiquidatable",
      "msg": "Account is not liquidatable (equity >= maintenance margin)"
    },
    {
      "code": 6021,
      "name": "orderNotFound",
      "msg": "Order not found"
    },
    {
      "code": 6022,
      "name": "marketHasHolders",
      "msg": "Market still has holders or resting orders"
    },
    {
      "code": 6023,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6024,
      "name": "faucetLimit",
      "msg": "Faucet amount above the per-call cap"
    },
    {
      "code": 6025,
      "name": "reduceOnlyViolation",
      "msg": "Reduce-only order would increase the position"
    },
    {
      "code": 6026,
      "name": "wrongMarket",
      "msg": "Wrong market for this instruction"
    },
    {
      "code": 6027,
      "name": "tooManyOrders",
      "msg": "Too many orders in one batch"
    },
    {
      "code": 6028,
      "name": "oracleNotStale",
      "msg": "Oracle is not stale enough to pause the market"
    },
    {
      "code": 6029,
      "name": "fundingTooEarly",
      "msg": "Funding was already cranked for this hour"
    },
    {
      "code": 6030,
      "name": "rollNotAllowed",
      "msg": "Auto-roll is off or the premium exceeds the user's limit"
    },
    {
      "code": 6031,
      "name": "replayClockBackwards",
      "msg": "Replay clock can only move forward"
    }
  ],
  "types": [
    {
      "name": "assetConfig",
      "docs": [
        "Per-asset risk and market parameters."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "oracle",
            "docs": [
              "Live: Pyth PriceUpdateV2 account (devnet sponsored feed). Replay: ReplayOracle PDA."
            ],
            "type": "pubkey"
          },
          {
            "name": "feedId",
            "docs": [
              "Pyth feed id (live assets)."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "perpMarket",
            "docs": [
              "The asset's perp Market PDA (set by init_market)."
            ],
            "type": "pubkey"
          },
          {
            "name": "lotsPerUnit",
            "docs": [
              "Perp base lots per whole unit (SOL 1_000, BTC 10_000)."
            ],
            "type": "u64"
          },
          {
            "name": "tickE6",
            "docs": [
              "Perp price tick in micro-USD (SOL 1_000, BTC 100_000). Multiple of lots_per_unit."
            ],
            "type": "u64"
          },
          {
            "name": "gridMultE9",
            "docs": [
              "Scenario grid: price multipliers (1e9 = spot) and their ln (Q32), first grid_n used."
            ],
            "type": {
              "array": [
                "u64",
                13
              ]
            }
          },
          {
            "name": "gridLnQ32",
            "type": {
              "array": [
                "i64",
                13
              ]
            }
          },
          {
            "name": "epsUpLnQ32",
            "docs": [
              "ln(1 + δ), ln(1 - δ) in Q32 for strike-adjacent scenarios."
            ],
            "type": "i64"
          },
          {
            "name": "epsDnLnQ32",
            "type": "i64"
          },
          {
            "name": "sigmaBps",
            "docs": [
              "Annualised volatility for the outcome model (keeper-updated)."
            ],
            "type": "u32"
          },
          {
            "name": "rangeBps",
            "docs": [
              "Scenario range (SOL 750 = ±7.5%, BTC 375)."
            ],
            "type": "u32"
          },
          {
            "name": "bufferBps",
            "docs": [
              "IM buffer (SOL 250, BTC 125)."
            ],
            "type": "u32"
          },
          {
            "name": "floorBps",
            "docs": [
              "Minimum scenario loss (SOL 250, BTC 125) → max 20x / 40x with protection."
            ],
            "type": "u32"
          },
          {
            "name": "haircutBps",
            "docs": [
              "Haircut on outcome value counted as collateral (1000 = 10%)."
            ],
            "type": "u32"
          },
          {
            "name": "strikeEpsBps",
            "docs": [
              "δ for strike-adjacent scenarios (5 = 0.05%)."
            ],
            "type": "u32"
          },
          {
            "name": "maxOracleAgeSec",
            "docs": [
              "Max oracle age accepted for margin/funding/liquidation."
            ],
            "type": "u32"
          },
          {
            "name": "fundingCapPpm",
            "docs": [
              "Funding rate cap per hour, parts per million."
            ],
            "type": "u32"
          },
          {
            "name": "gridN",
            "type": "u8"
          },
          {
            "name": "replay",
            "type": "u8"
          },
          {
            "name": "enabled",
            "type": "u8"
          },
          {
            "name": "pad",
            "type": {
              "array": [
                "u8",
                5
              ]
            }
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "assetParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "oracle",
            "docs": [
              "Pyth PriceUpdateV2 account (live) or ReplayOracle PDA (replay)."
            ],
            "type": "pubkey"
          },
          {
            "name": "feedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "lotsPerUnit",
            "type": "u64"
          },
          {
            "name": "tickE6",
            "type": "u64"
          },
          {
            "name": "sigmaBps",
            "type": "u32"
          },
          {
            "name": "rangeBps",
            "type": "u32"
          },
          {
            "name": "bufferBps",
            "type": "u32"
          },
          {
            "name": "floorBps",
            "type": "u32"
          },
          {
            "name": "haircutBps",
            "type": "u32"
          },
          {
            "name": "strikeEpsBps",
            "type": "u32"
          },
          {
            "name": "maxOracleAgeSec",
            "type": "u32"
          },
          {
            "name": "fundingCapPpm",
            "type": "u32"
          },
          {
            "name": "gridN",
            "docs": [
              "Odd, 3..=13. Default 13."
            ],
            "type": "u8"
          },
          {
            "name": "replay",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "claimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "payoutE6",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "config",
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "keeper",
            "docs": [
              "Creates/closes markets, updates σ, may run auto-roll."
            ],
            "type": "pubkey"
          },
          {
            "name": "replayAuthority",
            "docs": [
              "Writes the ReplayOracle."
            ],
            "type": "pubkey"
          },
          {
            "name": "usdcMint",
            "type": "pubkey"
          },
          {
            "name": "vault",
            "docs": [
              "Token account PDA [\"vault\"]: all user USDC and outcome escrow."
            ],
            "type": "pubkey"
          },
          {
            "name": "insurance",
            "docs": [
              "Token account PDA [\"insurance\"]: insurance fund."
            ],
            "type": "pubkey"
          },
          {
            "name": "pendingFeesE6",
            "docs": [
              "Taker fees collected in the vault, not yet swept to insurance."
            ],
            "type": "u64"
          },
          {
            "name": "totalInsurancePaidE6",
            "docs": [
              "Total paid by insurance to cover negative equity."
            ],
            "type": "u64"
          },
          {
            "name": "takerFeeBps",
            "type": "u16"
          },
          {
            "name": "liqFeeBps",
            "type": "u16"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "vaultBump",
            "type": "u8"
          },
          {
            "name": "insuranceBump",
            "type": "u8"
          },
          {
            "name": "mintBump",
            "type": "u8"
          },
          {
            "name": "layoutVersion",
            "type": "u8"
          },
          {
            "name": "pad",
            "type": {
              "array": [
                "u8",
                7
              ]
            }
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          },
          {
            "name": "assets",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "assetConfig"
                  }
                },
                4
              ]
            }
          }
        ]
      }
    },
    {
      "name": "deposited",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "amountE6",
            "type": "u64"
          },
          {
            "name": "collateralE6",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "fill",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "maker",
            "type": "pubkey"
          },
          {
            "name": "taker",
            "type": "pubkey"
          },
          {
            "name": "makerOrderId",
            "type": "u64"
          },
          {
            "name": "makerClientOrderId",
            "type": "u64"
          },
          {
            "name": "priceTicks",
            "type": "u64"
          },
          {
            "name": "qtyLots",
            "type": "u64"
          },
          {
            "name": "takerSide",
            "docs": [
              "0 = taker bought, 1 = taker sold."
            ],
            "type": "u8"
          },
          {
            "name": "takerFeeE6",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "fundingUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "ratePpm",
            "type": "i64"
          },
          {
            "name": "cumFunding",
            "type": "i64"
          },
          {
            "name": "oracleE6",
            "type": "u64"
          },
          {
            "name": "midE6",
            "type": "u64"
          },
          {
            "name": "ts",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "initConfigArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "keeper",
            "type": "pubkey"
          },
          {
            "name": "replayAuthority",
            "type": "pubkey"
          },
          {
            "name": "takerFeeBps",
            "type": "u16"
          },
          {
            "name": "liqFeeBps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "initMarketArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "asset",
            "type": "u8"
          },
          {
            "name": "side",
            "docs": [
              "0 = perp, 1 = above, 2 = below."
            ],
            "type": "u8"
          },
          {
            "name": "strikeE6",
            "docs": [
              "Outcome strike (micro-USD); 0 for perp."
            ],
            "type": "u64"
          },
          {
            "name": "expiryTs",
            "docs": [
              "Outcome expiry (unix s, replay clock for replay assets); 0 for perp."
            ],
            "type": "i64"
          },
          {
            "name": "series",
            "docs": [
              "0 perp, 1 hourly, 2 daily, 3 weekly, 4 demo10m, 5 replay."
            ],
            "type": "u8"
          },
          {
            "name": "sigmaOverrideBps",
            "docs": [
              "0 = use asset σ."
            ],
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "liquidated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "liquidator",
            "type": "pubkey"
          },
          {
            "name": "asset",
            "type": "u8"
          },
          {
            "name": "lots",
            "type": "i64"
          },
          {
            "name": "priceE6",
            "type": "u64"
          },
          {
            "name": "equityBeforeE6",
            "type": "i64"
          },
          {
            "name": "mmE6",
            "type": "u64"
          },
          {
            "name": "insuranceUsedE6",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "market",
      "docs": [
        "A perp or outcome market with its order book.",
        "Outcome book is in YES terms: bid = buy YES at p, ask = sell YES at p (= buy NO at 1 - p)."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "strikeE6",
            "docs": [
              "Outcome strike (micro-USD). 0 for perps."
            ],
            "type": "u64"
          },
          {
            "name": "expiryTs",
            "docs": [
              "Outcome expiry T (unix s; replay markets: replay clock). 0 for perps."
            ],
            "type": "i64"
          },
          {
            "name": "lnStrikeQ32",
            "docs": [
              "ln(strike_e6) in Q32 (outcomes)."
            ],
            "type": "i64"
          },
          {
            "name": "tickE6",
            "docs": [
              "Price tick in micro-USD (perp) or micro-USDC per contract (outcome, 10_000)."
            ],
            "type": "u64"
          },
          {
            "name": "lotsPerUnit",
            "docs": [
              "Base lots per unit (perp) or 1 (outcome: 1 lot = 1 contract)."
            ],
            "type": "u64"
          },
          {
            "name": "nextOrderId",
            "type": "u64"
          },
          {
            "name": "cumFunding",
            "docs": [
              "Perp: cumulative funding per lot, 1e-12 USDC (longs pay when it rises)."
            ],
            "type": "i64"
          },
          {
            "name": "lastFundingTs",
            "type": "i64"
          },
          {
            "name": "lastFundingRatePpm",
            "type": "i64"
          },
          {
            "name": "openInterestLots",
            "docs": [
              "Perp: total long lots."
            ],
            "type": "u64"
          },
          {
            "name": "escrowE6",
            "docs": [
              "Outcome: USDC held for minted YES/NO pairs (= open_pairs * 1e6 until claims start)."
            ],
            "type": "u64"
          },
          {
            "name": "openPairs",
            "docs": [
              "Outcome: YES/NO pairs outstanding."
            ],
            "type": "u64"
          },
          {
            "name": "settlePriceE6",
            "docs": [
              "Outcome: settlement price (micro-USD, rounded down; the YES/NO decision uses full precision)."
            ],
            "type": "u64"
          },
          {
            "name": "settlePublishTime",
            "type": "i64"
          },
          {
            "name": "createdTs",
            "type": "i64"
          },
          {
            "name": "totalVolumeLots",
            "type": "u64"
          },
          {
            "name": "holders",
            "docs": [
              "Outcome: number of user accounts holding a leg here (close_market needs 0)."
            ],
            "type": "u32"
          },
          {
            "name": "sigmaOverrideBps",
            "docs": [
              "Outcome: σ override (0 = asset σ)."
            ],
            "type": "u32"
          },
          {
            "name": "bidCount",
            "type": "u16"
          },
          {
            "name": "askCount",
            "type": "u16"
          },
          {
            "name": "asset",
            "type": "u8"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "series",
            "type": "u8"
          },
          {
            "name": "status",
            "type": "u8"
          },
          {
            "name": "outcome",
            "type": "u8"
          },
          {
            "name": "replay",
            "type": "u8"
          },
          {
            "name": "settledLate",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "layoutVersion",
            "type": "u8"
          },
          {
            "name": "pad",
            "type": {
              "array": [
                "u8",
                3
              ]
            }
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          },
          {
            "name": "bids",
            "docs": [
              "Best first: price desc, then order_id asc. Only [..bid_count] live."
            ],
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "order"
                  }
                },
                64
              ]
            }
          },
          {
            "name": "asks",
            "docs": [
              "Best first: price asc, then order_id asc. Only [..ask_count] live."
            ],
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "order"
                  }
                },
                64
              ]
            }
          }
        ]
      }
    },
    {
      "name": "oracleRead",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "conf",
            "type": "u64"
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "publishTime",
            "type": "i64"
          },
          {
            "name": "prevPublishTime",
            "type": "i64"
          },
          {
            "name": "ageSec",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "order",
      "docs": [
        "One resting order (64 bytes)."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "docs": [
              "UserAccount PDA of the maker (not the wallet)."
            ],
            "type": "pubkey"
          },
          {
            "name": "orderId",
            "type": "u64"
          },
          {
            "name": "clientOrderId",
            "type": "u64"
          },
          {
            "name": "priceTicks",
            "type": "u64"
          },
          {
            "name": "qtyLots",
            "docs": [
              "Remaining size."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "orderArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "side",
            "docs": [
              "0 = bid (buy; outcome: buy YES), 1 = ask (sell; outcome: sell YES = buy NO at 1-p)."
            ],
            "type": "u8"
          },
          {
            "name": "priceTicks",
            "type": "u64"
          },
          {
            "name": "qtyLots",
            "type": "u64"
          },
          {
            "name": "orderType",
            "docs": [
              "0 = Limit, 1 = IOC, 2 = PostOnly."
            ],
            "type": "u8"
          },
          {
            "name": "clientOrderId",
            "type": "u64"
          },
          {
            "name": "reduceOnly",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "orderCancelled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "orderId",
            "type": "u64"
          },
          {
            "name": "clientOrderId",
            "type": "u64"
          },
          {
            "name": "remainingLots",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "orderPlaced",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "orderId",
            "type": "u64"
          },
          {
            "name": "clientOrderId",
            "type": "u64"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "priceTicks",
            "type": "u64"
          },
          {
            "name": "qtyLots",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "outcomePosition",
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "docs": [
              "Market PDA (Pubkey::default() = empty slot)."
            ],
            "type": "pubkey"
          },
          {
            "name": "qty",
            "docs": [
              "> 0 YES contracts, < 0 NO contracts."
            ],
            "type": "i64"
          },
          {
            "name": "lockedQty",
            "docs": [
              "Contracts of the held side reserved by resting closing orders."
            ],
            "type": "u64"
          },
          {
            "name": "costE6",
            "docs": [
              "Net cash paid (display only)."
            ],
            "type": "i64"
          },
          {
            "name": "strikeE6",
            "type": "u64"
          },
          {
            "name": "expiryTs",
            "type": "i64"
          },
          {
            "name": "openBidLots",
            "type": "u64"
          },
          {
            "name": "openAskLots",
            "type": "u64"
          },
          {
            "name": "asset",
            "type": "u8"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "pad",
            "type": {
              "array": [
                "u8",
                6
              ]
            }
          }
        ]
      }
    },
    {
      "name": "perpPosition",
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "baseLots",
            "type": "i64"
          },
          {
            "name": "quoteE6",
            "docs": [
              "Signed cost basis: -Σ(signed fill notional). Entry price = -quote / base."
            ],
            "type": "i64"
          },
          {
            "name": "fundingSnapshot",
            "docs": [
              "Market.cum_funding at the last funding settlement."
            ],
            "type": "i64"
          },
          {
            "name": "openBidLots",
            "type": "u64"
          },
          {
            "name": "openAskLots",
            "type": "u64"
          },
          {
            "name": "realizedPnlE6",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "priceFeedMessage",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feedId",
            "docs": [
              "`FeedId` but avoid the type alias because of compatibility issues with Anchor's `idl-build` feature."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "conf",
            "type": "u64"
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "publishTime",
            "docs": [
              "The timestamp of this price update in seconds"
            ],
            "type": "i64"
          },
          {
            "name": "prevPublishTime",
            "docs": [
              "The timestamp of the previous price update. This field is intended to allow users to",
              "identify the single unique price update for any moment in time:",
              "for any time t, the unique update is the one such that prev_publish_time < t <= publish_time.",
              "",
              "Note that there may not be such an update while we are migrating to the new message-sending logic,",
              "as some price updates on pythnet may not be sent to other chains (because the message-sending",
              "logic may not have triggered). We can solve this problem by making the message-sending mandatory",
              "(which we can do once publishers have migrated over).",
              "",
              "Additionally, this field may be equal to publish_time if the message is sent on a slot where",
              "where the aggregation was unsuccesful. This problem will go away once all publishers have",
              "migrated over to a recent version of pyth-agent."
            ],
            "type": "i64"
          },
          {
            "name": "emaPrice",
            "type": "i64"
          },
          {
            "name": "emaConf",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "priceUpdateV2",
      "docs": [
        "A price update account. This account is used by the Pyth Receiver program to store a verified price update from a Pyth price feed.",
        "It contains:",
        "- `write_authority`: The write authority for this account. This authority can close this account to reclaim rent or update the account to contain a different price update.",
        "- `verification_level`: The [`VerificationLevel`] of this price update. This represents how many Wormhole guardian signatures have been verified for this price update.",
        "- `price_message`: The actual price update.",
        "- `posted_slot`: The slot at which this price update was posted."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "writeAuthority",
            "type": "pubkey"
          },
          {
            "name": "verificationLevel",
            "type": {
              "defined": {
                "name": "verificationLevel"
              }
            }
          },
          {
            "name": "priceMessage",
            "type": {
              "defined": {
                "name": "priceFeedMessage"
              }
            }
          },
          {
            "name": "postedSlot",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "protectedOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "outcomeMarket",
            "type": "pubkey"
          },
          {
            "name": "perpLots",
            "type": "i64"
          },
          {
            "name": "contracts",
            "type": "i64"
          },
          {
            "name": "imWithoutE6",
            "type": "u64"
          },
          {
            "name": "imWithE6",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "replayOracle",
      "docs": [
        "Prices and clock for replay assets (\"Replay 10 Oct 2025\"). Written only by the",
        "replay authority from public 1-minute candles (Coinbase primary, Binance cross-check).",
        "Never read by live markets."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "replayTs",
            "docs": [
              "Replay clock: the historical time being replayed (unix s)."
            ],
            "type": "i64"
          },
          {
            "name": "lastPushTs",
            "docs": [
              "Real time of the last push."
            ],
            "type": "i64"
          },
          {
            "name": "pricesE6",
            "docs": [
              "Indexed by asset id (only replay assets used)."
            ],
            "type": {
              "array": [
                "u64",
                4
              ]
            }
          },
          {
            "name": "confE6",
            "type": {
              "array": [
                "u64",
                4
              ]
            }
          },
          {
            "name": "sourceTs",
            "docs": [
              "Historical candle time each price came from."
            ],
            "type": {
              "array": [
                "i64",
                4
              ]
            }
          },
          {
            "name": "sourceHash",
            "docs": [
              "sha256 of the candle file the replay feeder reads."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "speed",
            "docs": [
              "Replay seconds per real second (informational)."
            ],
            "type": "u32"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "pad",
            "type": {
              "array": [
                "u8",
                3
              ]
            }
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          }
        ]
      }
    },
    {
      "name": "replayPriceArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "replayTs",
            "type": "i64"
          },
          {
            "name": "pricesE6",
            "type": {
              "array": [
                "u64",
                4
              ]
            }
          },
          {
            "name": "confE6",
            "type": {
              "array": [
                "u64",
                4
              ]
            }
          },
          {
            "name": "sourceTs",
            "type": {
              "array": [
                "i64",
                4
              ]
            }
          },
          {
            "name": "sourceHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "speed",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "replayPriceUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "replayTs",
            "type": "i64"
          },
          {
            "name": "pricesE6",
            "type": {
              "array": [
                "u64",
                4
              ]
            }
          },
          {
            "name": "sourceHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "rollArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "closePriceTicks",
            "docs": [
              "Sell the expiring leg at >= this price (ticks, YES terms) via IOC; 0 = let it settle."
            ],
            "type": "u64"
          },
          {
            "name": "openPriceTicks",
            "docs": [
              "Buy the new protection at <= this price (ticks, held-side terms) via IOC."
            ],
            "type": "u64"
          },
          {
            "name": "contracts",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "settled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "priceE6",
            "type": "u64"
          },
          {
            "name": "publishTime",
            "type": "i64"
          },
          {
            "name": "outcome",
            "type": "u8"
          },
          {
            "name": "late",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "userAccount",
      "docs": [
        "One margin account (sub-account). PDA [\"user\", owner, sub_id u16 LE]."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "subId",
            "type": "u16"
          },
          {
            "name": "hasPerp",
            "docs": [
              "Offset 42: 1 iff any perp base_lots != 0 (for getProgramAccounts filters)."
            ],
            "type": "u8"
          },
          {
            "name": "replay",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "legCount",
            "type": "u8"
          },
          {
            "name": "pad0",
            "type": {
              "array": [
                "u8",
                2
              ]
            }
          },
          {
            "name": "collateralE6",
            "docs": [
              "Realized USDC balance."
            ],
            "type": "i64"
          },
          {
            "name": "lockedE6",
            "docs": [
              "Cash reserved by resting outcome orders."
            ],
            "type": "u64"
          },
          {
            "name": "totalDepositedE6",
            "type": "u64"
          },
          {
            "name": "totalWithdrawnE6",
            "type": "u64"
          },
          {
            "name": "rollMaxPremiumE6",
            "docs": [
              "Auto-roll: max premium per roll (0 = off)."
            ],
            "type": "u64"
          },
          {
            "name": "reserved0",
            "type": {
              "array": [
                "u8",
                8
              ]
            }
          },
          {
            "name": "perps",
            "docs": [
              "Indexed by asset id."
            ],
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "perpPosition"
                  }
                },
                4
              ]
            }
          },
          {
            "name": "legs",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "outcomePosition"
                  }
                },
                8
              ]
            }
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          }
        ]
      }
    },
    {
      "name": "verificationLevel",
      "docs": [
        "Pyth price updates are bridged to all blockchains via Wormhole.",
        "Using the price updates on another chain requires verifying the signatures of the Wormhole guardians.",
        "The usual process is to check the signatures for two thirds of the total number of guardians, but this can be cumbersome on Solana because of the transaction size limits,",
        "so we also allow for partial verification.",
        "",
        "This enum represents how much a price update has been verified:",
        "- If `Full`, we have verified the signatures for two thirds of the current guardians.",
        "- If `Partial`, only `num_signatures` guardian signatures have been checked.",
        "",
        "# Warning",
        "Using partially verified price updates is dangerous, as it lowers the threshold of guardians that need to collude to produce a malicious price update."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "partial",
            "fields": [
              {
                "name": "numSignatures",
                "type": "u8"
              }
            ]
          },
          {
            "name": "full"
          }
        ]
      }
    },
    {
      "name": "withdrawn",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "amountE6",
            "type": "u64"
          },
          {
            "name": "collateralE6",
            "type": "i64"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "btcUsdFeedId",
      "type": {
        "array": [
          "u8",
          32
        ]
      },
      "value": "[230, 45, 246, 200, 180, 168, 95, 225, 166, 125, 180, 77, 193, 45, 229, 219, 51, 15, 122, 198, 107, 114, 220, 101, 138, 254, 223, 15, 74, 65, 91, 67]"
    },
    {
      "name": "configSeed",
      "type": "bytes",
      "value": "[99, 111, 110, 102, 105, 103]"
    },
    {
      "name": "faucetMaxE6",
      "docs": [
        "Faucet cap per call (devnet only): 10_000 USDC."
      ],
      "type": "u64",
      "value": "10000000000"
    },
    {
      "name": "insuranceSeed",
      "type": "bytes",
      "value": "[105, 110, 115, 117, 114, 97, 110, 99, 101]"
    },
    {
      "name": "marketSeed",
      "type": "bytes",
      "value": "[109, 97, 114, 107, 101, 116]"
    },
    {
      "name": "maxBatchOrders",
      "docs": [
        "Max orders in one place_orders call."
      ],
      "type": "u8",
      "value": "8"
    },
    {
      "name": "pauseMinStaleSec",
      "docs": [
        "Admin may pause a market only if its oracle is older than this."
      ],
      "type": "i64",
      "value": "1800"
    },
    {
      "name": "replayOracleSeed",
      "type": "bytes",
      "value": "[114, 101, 112, 108, 97, 121, 95, 111, 114, 97, 99, 108, 101]"
    },
    {
      "name": "solUsdFeedId",
      "docs": [
        "Pyth feed ids (same on devnet and mainnet)."
      ],
      "type": {
        "array": [
          "u8",
          32
        ]
      },
      "value": "[239, 13, 139, 111, 218, 44, 235, 164, 29, 161, 93, 64, 149, 209, 218, 57, 42, 13, 47, 142, 208, 198, 199, 188, 15, 76, 250, 200, 194, 128, 181, 109]"
    },
    {
      "name": "usdcDecimals",
      "docs": [
        "USDC decimals (mock USDC on devnet)."
      ],
      "type": "u8",
      "value": "6"
    },
    {
      "name": "usdcMintSeed",
      "type": "bytes",
      "value": "[117, 115, 100, 99, 95, 109, 105, 110, 116]"
    },
    {
      "name": "userSeed",
      "type": "bytes",
      "value": "[117, 115, 101, 114]"
    },
    {
      "name": "vaultSeed",
      "type": "bytes",
      "value": "[118, 97, 117, 108, 116]"
    }
  ]
};
