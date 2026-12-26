// 由 build/build.ts 生成，不手改。用法：<script src="sample-data.js"></script>，然后读 window.SAMPLE。
window.SAMPLE = {
 "schema": "canon-timeline-sample/v1",
 "note": "全部求解结果由 nb-canon 世界内核算出；模式是 planned（写了的与定了的一起算）。历法与日期是为样本编的，人物与情节取自星瑕完整样本并有改动。",
 "custom": {
  "name": "星瑕自定义历法",
  "calendar": {
   "version": 2,
   "unit": "minute",
   "hoursPerDay": 24,
   "minutesPerHour": 60,
   "months": [
    {
     "id": "shuang",
     "name": "霜月",
     "days": 36
    },
    {
     "id": "xue",
     "name": "雪月",
     "days": 36
    },
    {
     "id": "rong",
     "name": "融月",
     "days": 36
    },
    {
     "id": "hua",
     "name": "花月",
     "days": 36
    },
    {
     "id": "yu",
     "name": "雨月",
     "days": 36
    },
    {
     "id": "yan",
     "name": "炎月",
     "days": 36
    },
    {
     "id": "jin",
     "name": "金月",
     "days": 36
    },
    {
     "id": "sui",
     "name": "穗月",
     "days": 36
    },
    {
     "id": "ku",
     "name": "枯月",
     "days": 36
    },
    {
     "id": "ye",
     "name": "夜月",
     "days": 36
    }
   ],
   "leap": [
    {
     "every": 4,
     "offset": 2,
     "months": {
      "ye": 37
     }
    }
   ],
   "eras": [
    {
     "id": "wang",
     "name": "王历",
     "start": 1
    },
    {
     "id": "xing",
     "name": "星纪",
     "start": 601
    }
   ],
   "periods": [
    {
     "id": "dawn",
     "name": "清晨",
     "from": 5,
     "to": 8
    },
    {
     "id": "morning",
     "name": "上午",
     "from": 8,
     "to": 12
    },
    {
     "id": "noon",
     "name": "中午",
     "from": 12,
     "to": 14
    },
    {
     "id": "afternoon",
     "name": "下午",
     "from": 14,
     "to": 18
    },
    {
     "id": "dusk",
     "name": "傍晚",
     "from": 18,
     "to": 20
    },
    {
     "id": "night",
     "name": "夜里",
     "from": 20,
     "to": 5
    },
    {
     "id": "deep",
     "name": "深夜",
     "from": 23,
     "to": 3
    }
   ]
  },
  "calendarValid": true,
  "dayOne": {
   "era": "xing",
   "year": 21,
   "month": "jin",
   "day": 26
  },
  "fuzzy": {
   "words": {
    "几天": {
     "min": 2,
     "max": 9,
     "unit": "day"
    },
    "几个月": {
     "min": 2,
     "max": 11,
     "unit": "month"
    },
    "几年": {
     "min": 2,
     "max": 9,
     "unit": "year"
    },
    "不久": {
     "min": 0,
     "max": 7,
     "unit": "day"
    },
    "多年": {
     "min": 5,
     "unit": "year"
    }
   },
   "approx": {
    "year": 1,
    "month": 1,
    "day": 1,
    "hour": 1
   }
  },
  "people": [
   {
    "id": "e1",
    "key": "xia",
    "name": "星瑕",
    "summary": "哥哥。隐退的魔法少女，能倒回时间"
   },
   {
    "id": "e2",
    "key": "jin",
    "name": "星瑾",
    "summary": "妹妹，南城中学初三"
   },
   {
    "id": "e3",
    "key": "hui",
    "name": "彗",
    "summary": "魔偶师，造了星瑕逃出来用的魔偶"
   },
   {
    "id": "e4",
    "key": "lin",
    "name": "林鸢",
    "summary": "巡检组一队队长，搬进隔壁"
   },
   {
    "id": "e5",
    "key": "ge",
    "name": "葛川",
    "summary": "当年押送星瑕的人，现在是学校安保主任"
   }
  ],
  "chapters": [
   {
    "id": "1",
    "title": "好哥哥真难当",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "1",
     "range": {
      "lo": 322496940,
      "hi": 322497119
     },
     "anchored": 1,
     "unanchored": 1,
     "conflict": 0,
     "earliestBy": "c12",
     "latestBy": "c12",
     "earliest": {
      "refs": [
       "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年金月26日",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      },
      "day": 26
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      },
      "day": 26
     }
    }
   },
   {
    "id": "2",
    "title": "用钱说话",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "2",
     "range": {
      "lo": 322500360,
      "hi": 322501139
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c14",
     "latestBy": "c15",
     "earliest": {
      "refs": [
       "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
       "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
      ],
      "total": 2
     },
     "text": "星纪21年金月",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      }
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      }
     }
    }
   },
   {
    "id": "5",
    "title": "面馆的第一天",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "5",
     "range": {
      "lo": 322511760,
      "hi": 322511879
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c16",
     "latestBy": "c16",
     "earliest": {
      "refs": [
       "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年金月36日",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      },
      "day": 36
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      },
      "day": 36
     }
    }
   },
   {
    "id": "6",
    "title": "巷尾的低语",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "6",
     "range": {
      "lo": 322511760,
      "hi": 322511879
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c17",
     "latestBy": "c17",
     "earliest": {
      "refs": [
       "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
       "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
       "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
      ],
      "total": 2
     },
     "text": "星纪21年金月36日",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      },
      "day": 36
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      },
      "day": 36
     }
    }
   },
   {
    "id": "7",
    "title": "草莓蛋糕",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "7",
     "range": {
      "lo": 322522200,
      "hi": 322522319
     },
     "anchored": 1,
     "unanchored": 2,
     "conflict": 0,
     "earliestBy": "c20",
     "latestBy": "c20",
     "earliest": {
      "refs": [
       "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年穗月7日",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      },
      "day": 7
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      },
      "day": 7
     }
    }
   },
   {
    "id": "9",
    "title": "旧址雨夜",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "9",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 1
    }
   },
   {
    "id": "11",
    "title": "雨夜的伞",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "11",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 1
    }
   },
   {
    "id": "12",
    "title": "瑕的信号",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "12",
     "range": {
      "lo": 322525080,
      "hi": 322535279
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c23",
     "latestBy": "c23",
     "earliest": {
      "refs": [
       "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
       "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
       "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
      ],
      "total": 2
     },
     "text": "星纪21年穗月",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      }
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      }
     }
    }
   },
   {
    "id": "13",
    "title": "新邻居",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "13",
     "range": {
      "lo": 322545600,
      "hi": 322547039
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c24",
     "latestBy": "c24",
     "earliest": {
      "refs": [
       "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年穗月24日",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      },
      "day": 24
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      },
      "day": 24
     }
    }
   },
   {
    "id": "16",
    "title": "门禁卡",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "16",
     "range": {
      "lo": 322558500,
      "hi": 322558739
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c25",
     "latestBy": "c25",
     "earliest": {
      "refs": [
       "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年穗月",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      }
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      }
     }
    }
   },
   {
    "id": "17",
    "title": "灾蚀巢",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "17",
     "range": {
      "lo": 322552800,
      "hi": 322554239
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c26",
     "latestBy": "c26",
     "earliest": {
      "refs": [
       "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年穗月29日",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      },
      "day": 29
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      },
      "day": 29
     }
    }
   },
   {
    "id": "19",
    "title": "老街封了",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "19",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 2
    }
   },
   {
    "id": "22",
    "title": "那条线上的南城",
    "line": "l2",
    "time": {
     "kind": "chapter",
     "chapter": "22",
     "range": {
      "lo": 322500960,
      "hi": 322511039
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c43",
     "latestBy": "c44",
     "earliest": {
      "refs": [
       "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
       "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
       "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
      ],
      "total": 3
     },
     "latest": {
      "refs": [
       "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":35,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"第十天\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年金月",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      }
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "jin",
       "name": "金月"
      }
     }
    }
   },
   {
    "id": "24",
    "title": "文化祭",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "24",
     "range": {
      "lo": 322590540,
      "hi": 322591079
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c29",
     "latestBy": "c30",
     "earliest": {
      "refs": [
       "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年枯月19日",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      },
      "day": 19
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      },
      "day": 19
     }
    }
   },
   {
    "id": "25",
    "title": "钟楼",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "25",
     "range": {
      "lo": 322591080,
      "hi": 322591359
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c31",
     "latestBy": "c32",
     "earliest": {
      "refs": [
       "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}",
       "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
      ],
      "total": 2
     },
     "text": "星纪21年枯月19日",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      },
      "day": 19
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      },
      "day": 19
     }
    }
   },
   {
    "id": "26",
    "title": "第二次的清晨",
    "line": "l1",
    "time": {
     "kind": "chapter",
     "chapter": "26",
     "range": {
      "lo": 322590540,
      "hi": 322591079
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c38",
     "latestBy": "c39",
     "earliest": {
      "refs": [
       "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}",
       "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年枯月19日",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      },
      "day": 19
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      },
      "day": 19
     }
    }
   },
   {
    "id": "27",
    "title": "安全屋",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "27",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 0
    }
   },
   {
    "id": "30",
    "title": "第九层",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "30",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 0
    }
   },
   {
    "id": "33",
    "title": "冬至夜的研究室",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "33",
     "range": {
      "lo": 322627440,
      "hi": 322627979
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c35",
     "latestBy": "c35",
     "earliest": {
      "refs": [
       "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}",
       "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}",
       "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
      ],
      "total": 2
     },
     "text": "星纪21年夜月",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ye",
       "name": "夜月"
      }
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ye",
       "name": "夜月"
      }
     }
    }
   },
   {
    "id": "38",
    "title": "双王",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "38",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 0
    }
   }
  ],
  "beats": [
   {
    "key": "hui-born",
    "id": "c1",
    "line": "main",
    "order": "a0",
    "text": "彗出生",
    "description": "按她自己说的年份。",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e3"
    ],
    "when": [
     {
      "kind": "birth",
      "who": "e3",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "date",
      "era": "wang",
      "year": 593,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "birth"
   },
   {
    "key": "hui-born-file",
    "id": "c2",
    "line": "main",
    "order": "a1",
    "text": "彗出生（总局档案上的年份）",
    "description": "档案比她自己说的晚两年。",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e3"
    ],
    "when": [
     {
      "kind": "birth",
      "who": "e3",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "date",
      "era": "wang",
      "year": 595,
      "quote": "档案登记的出生年份",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "birth-ambiguous：同一个人有两条出生"
   },
   {
    "key": "xia-born",
    "id": "c3",
    "line": "main",
    "order": "a2",
    "text": "星瑕出生",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "birth",
      "who": "e1",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "date",
      "era": "xing",
      "year": 1,
      "month": "hua",
      "day": 12,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "birth + 精确日期"
   },
   {
    "key": "jin-born",
    "id": "c4",
    "line": "main",
    "order": "a3",
    "text": "星瑾出生",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "birth",
      "who": "e2",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "date",
      "era": "xing",
      "year": 6,
      "month": "sui",
      "day": 7,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "birth + 精确日期"
   },
   {
    "key": "disaster",
    "id": "c5",
    "line": "main",
    "order": "a4",
    "text": "冬至夜，父母失控，南城半城塌陷",
    "description": "星瑕为护住妹妹觉醒，第一次倒回时间。",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1",
     "e2",
     "e3"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 18,
      "month": "ye",
      "day": 18,
      "period": "deep",
      "quote": "三年前冬至夜",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "age",
      "who": "e1",
      "years": {
       "min": 17,
       "max": 17
      },
      "quote": "十七岁那年",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "精确到时段 + 年龄"
   },
   {
    "key": "aunt",
    "id": "c6",
    "line": "main",
    "order": "a5",
    "text": "星瑾被送去姨妈家寄住",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c5",
      "gap": {
       "min": 3,
       "max": 10,
       "unit": "day"
      },
      "quote": "头七刚过",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "lasts",
      "lasts": {
       "min": 2,
       "max": 3,
       "unit": "year"
      },
      "quote": "一住就是快三年",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c5"
    ],
    "shows": "after + lasts（有长度的事）"
   },
   {
    "key": "front",
    "id": "c7",
    "line": "main",
    "order": "a6",
    "text": "星瑕在前线当王牌，星核上多了三道裂纹",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "quote",
      "quote": "打仗的那两年",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c5"
    ],
    "shows": "只有原话，读不出时间"
   },
   {
    "key": "jail",
    "id": "c8",
    "line": "main",
    "order": "a7",
    "text": "严鹤安了罪名，星瑕被软禁进静默所",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1",
     "e5"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 20,
      "month": "jin",
      "approx": true,
      "quote": "大概去年秋天",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c7"
    ],
    "shows": "approx：大约某月"
   },
   {
    "key": "record",
    "id": "c9",
    "line": "main",
    "order": "a8",
    "text": "彗在 03 号空壳里录下证词",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e3"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 20,
      "month": "ye",
      "day": 37,
      "quote": "旧历书上的最后一天",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c8"
    ],
    "shows": "time-invalid：改历法以后夜月没有 37 日"
   },
   {
    "key": "escape",
    "id": "c10",
    "line": "main",
    "order": "a9",
    "text": "雨夜，星瑕靠 01 号魔偶逃出静默所",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1",
     "e3"
    ],
    "when": [
     {
      "kind": "before",
      "of": "c12",
      "gap": {
       "min": 5,
       "max": 7,
       "unit": "month"
      },
      "quote": "半年前的雨夜",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c8"
    ],
    "shows": "before + 范围"
   },
   {
    "key": "home",
    "id": "c11",
    "line": "main",
    "order": "aA",
    "text": "星瑕以哥哥的样子回来，把星瑾接回家",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "before",
      "of": "c12",
      "gap": {
       "min": 7,
       "max": 7,
       "unit": "day"
      },
      "quote": "开学前一周",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c10",
     "c6"
    ],
    "shows": "before + 确切间隔"
   },
   {
    "key": "egg",
    "id": "c12",
    "line": "main",
    "order": "aB",
    "text": "早餐，星瑾不吃煎蛋，出门上学",
    "certainty": "decided",
    "written": true,
    "chapter": "1",
    "quote": "“我说过不吃煎蛋。”星瑾把盘子推开，拎起书包走了。",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "jin",
      "day": 26,
      "period": "dawn",
      "basis": {
       "kind": "telling",
       "id": "t1"
      }
     }
    ],
    "causedBy": [
     "c11"
    ],
    "shows": "第 1 天"
   },
   {
    "key": "mirror",
    "id": "c13",
    "line": "main",
    "order": "aC",
    "text": "镜子里的少年散开，露出银白长发",
    "certainty": "decided",
    "written": true,
    "chapter": "1",
    "quote": "镜子里那个瘦高的少年像水面一样晃了晃，散开了。",
    "cast": [
     "e1"
    ],
    "when": [],
    "causedBy": [],
    "shows": "没有时间说法"
   },
   {
    "key": "card",
    "id": "c14",
    "line": "main",
    "order": "aD",
    "text": "星瑕办了张卡，存进两万给妹妹",
    "certainty": "decided",
    "written": true,
    "chapter": "2",
    "quote": "他把两万块存进新办的卡里，觉得这就是第一条守则。",
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "jin",
      "day": 28,
      "period": "afternoon",
      "quote": "第三天下午",
      "basis": {
       "kind": "telling",
       "id": "t3"
      }
     }
    ],
    "causedBy": [
     "c12"
    ],
    "shows": "第 3 天下午"
   },
   {
    "key": "refuse",
    "id": "c15",
    "line": "main",
    "order": "aE",
    "text": "星瑾没碰那张卡：“三年，一个电话都没有”",
    "certainty": "decided",
    "written": true,
    "chapter": "2",
    "quote": "当天夜里，星瑾没有碰那张卡。“三年，一个电话都没有。”",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c14",
      "gap": {
       "min": 4,
       "max": 9,
       "unit": "hour"
      },
      "quote": "当天夜里",
      "basis": {
       "kind": "telling",
       "id": "t4"
      }
     }
    ],
    "causedBy": [
     "c14"
    ],
    "shows": "after + 小时"
   },
   {
    "key": "plates",
    "id": "c16",
    "line": "main",
    "order": "aF",
    "text": "星瑕在陈家面馆连摔三只碗",
    "certainty": "decided",
    "written": true,
    "chapter": "5",
    "quote": "第十一天中午，他摔了第三只碗。陈叔叹了口气。",
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "jin",
      "day": 36,
      "period": "noon",
      "quote": "第十一天中午",
      "basis": {
       "kind": "telling",
       "id": "t5"
      }
     }
    ],
    "causedBy": [
     "c15"
    ]
   },
   {
    "key": "report",
    "id": "c17",
    "line": "main",
    "order": "aG",
    "text": "同一时刻，葛川把星瑕的行踪报给严鹤",
    "certainty": "decided",
    "written": true,
    "chapter": "6",
    "quote": "就在碗碎的那个中午，葛川拨通了副部长的电话。",
    "cast": [
     "e5"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c16",
      "gap": {
       "min": 0,
       "max": 0,
       "unit": "minute"
      },
      "quote": "就在碗碎的那个中午",
      "basis": {
       "kind": "telling",
       "id": "t6"
      }
     }
    ],
    "causedBy": [],
    "shows": "跨章的同时组"
   },
   {
    "key": "teach",
    "id": "c18",
    "line": "main",
    "order": "aH",
    "text": "彗教星瑕给魔偶换灯芯",
    "certainty": "decided",
    "written": true,
    "chapter": "7",
    "quote": "彗把镊子塞给他：“先学会换灯芯。”",
    "cast": [
     "e1",
     "e3"
    ],
    "when": [],
    "causedBy": [],
    "shows": "无锚分量的起点"
   },
   {
    "key": "lamp",
    "id": "c19",
    "line": "main",
    "order": "aI",
    "text": "星瑕自己换好了第一根灯芯",
    "certainty": "decided",
    "written": true,
    "chapter": "7",
    "quote": "一星期以后，他自己换好了第一根。",
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c18",
      "gap": {
       "min": 7,
       "max": 7,
       "unit": "day"
      },
      "quote": "一星期以后",
      "basis": {
       "kind": "telling",
       "id": "t8"
      }
     }
    ],
    "causedBy": [
     "c18"
    ],
    "shows": "无锚的相对分量：只知道隔七天，不知道是哪天"
   },
   {
    "key": "cake",
    "id": "c20",
    "line": "main",
    "order": "aJ",
    "text": "星瑾生日，烤塌了一半的草莓蛋糕换来一声“哥”",
    "certainty": "decided",
    "written": true,
    "chapter": "7",
    "quote": "蛋糕塌了一半。她切下一角，很小声地叫了一声“哥”。",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "sui",
      "day": 7,
      "period": "dusk",
      "basis": {
       "kind": "telling",
       "id": "t9"
      }
     },
     {
      "kind": "age",
      "who": "e2",
      "years": {
       "min": 15,
       "max": 15
      },
      "quote": "十五岁生日",
      "basis": {
       "kind": "telling",
       "id": "t9"
      }
     }
    ],
    "causedBy": [
     "c15"
    ],
    "shows": "日期 + 年龄，正好在生日那天"
   },
   {
    "key": "search",
    "id": "c21",
    "line": "main",
    "order": "aK",
    "text": "二队查封彗的工作室，彗被带走",
    "certainty": "decided",
    "written": true,
    "chapter": "9",
    "quote": "第二十二天的雨夜，封条贴上了地下车库。彗被带走了。",
    "cast": [
     "e3"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "sui",
      "day": 11,
      "period": "night",
      "quote": "第二十二天的雨夜",
      "basis": {
       "kind": "telling",
       "id": "t10"
      }
     }
    ],
    "causedBy": [
     "c17"
    ],
    "shows": "打架的环上的一件"
   },
   {
    "key": "rain",
    "id": "c22",
    "line": "main",
    "order": "aL",
    "text": "灾蚀涌上街头，星瑕当街变身，被星瑾看见",
    "certainty": "decided",
    "written": true,
    "chapter": "11",
    "quote": "三天后又是雨夜。伞掉在地上，她看着银发的哥哥。",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c21",
      "gap": {
       "min": 3,
       "max": 3,
       "unit": "day"
      },
      "quote": "三天后",
      "basis": {
       "kind": "telling",
       "id": "t11"
      }
     }
    ],
    "causedBy": [
     "c21"
    ],
    "shows": "after + 三天（跟着打架的环一起变成不可确定）"
   },
   {
    "key": "signal",
    "id": "c23",
    "line": "main",
    "order": "aM",
    "text": "林鸢从银行监控里认出“瑕”还活着",
    "certainty": "decided",
    "written": true,
    "chapter": "12",
    "quote": "几天以后，林鸢把监控停在一缕银发上。",
    "cast": [
     "e4"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c20",
      "gap": {
       "word": "几天"
      },
      "quote": "几天以后",
      "basis": {
       "kind": "telling",
       "id": "t12"
      }
     }
    ],
    "causedBy": [
     "c14"
    ],
    "shows": "模糊词：几天"
   },
   {
    "key": "move",
    "id": "c24",
    "line": "main",
    "order": "aN",
    "text": "林鸢搬进隔壁，送来一盒绿豆糕",
    "certainty": "decided",
    "written": true,
    "chapter": "13",
    "quote": "第三十五天，隔壁搬来一个二十六岁的保险调查员。证件上写的是二十八。",
    "cast": [
     "e4",
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "sui",
      "day": 24,
      "quote": "第三十五天",
      "basis": {
       "kind": "telling",
       "id": "t13"
      }
     },
     {
      "kind": "age",
      "who": "e4",
      "years": {
       "min": 26,
       "max": 26
      },
      "quote": "二十六岁",
      "basis": {
       "kind": "telling",
       "id": "t13"
      }
     },
     {
      "kind": "age",
      "who": "e4",
      "years": {
       "min": 28,
       "max": 28
      },
      "quote": "证件上写的是二十八",
      "basis": {
       "kind": "telling",
       "id": "t13"
      }
     }
    ],
    "causedBy": [
     "c23"
    ],
    "shows": "time-age-disagree：两条年龄没有共同的岁数"
   },
   {
    "key": "visit",
    "id": "c25",
    "line": "main",
    "order": "aO",
    "text": "葛川深夜上门，留下一张门禁卡",
    "certainty": "decided",
    "written": true,
    "chapter": "16",
    "quote": "第四十三天深夜，有人敲门。“当年是我把你送进去的。”",
    "cast": [
     "e5",
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "sui",
      "day": 32,
      "period": "deep",
      "quote": "第四十三天深夜",
      "basis": {
       "kind": "telling",
       "id": "t14"
      }
     }
    ],
    "causedBy": [
     "c17"
    ]
   },
   {
    "key": "missing",
    "id": "c26",
    "line": "main",
    "order": "aP",
    "text": "小满说哥哥陈屿两天没回家",
    "certainty": "decided",
    "written": true,
    "chapter": "17",
    "quote": "“是第四十天的事，”小满说，“我哥两天没回家了。”",
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "sui",
      "day": 29,
      "quote": "第四十天",
      "basis": {
       "kind": "telling",
       "id": "t15"
      }
     }
    ],
    "causedBy": [],
    "shows": "time-placement-mismatch：先后排在葛川上门之后，时间却更早"
   },
   {
    "key": "code",
    "id": "c27",
    "line": "main",
    "order": "aQ",
    "text": "门缝下塞进彗的暗号：“我在静默所”",
    "certainty": "decided",
    "written": true,
    "chapter": "19",
    "quote": "彗被带走整整五十天，门缝下塞进一张纸条。当天夜里，林鸢敲了门。",
    "cast": [
     "e1",
     "e3"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c21",
      "gap": {
       "min": 50,
       "max": 50,
       "unit": "day"
      },
      "quote": "彗被带走整整五十天",
      "basis": {
       "kind": "telling",
       "id": "t16"
      }
     },
     {
      "kind": "before",
      "of": "c28",
      "gap": {
       "min": 0,
       "max": 12,
       "unit": "hour"
      },
      "quote": "当天夜里，林鸢敲了门",
      "basis": {
       "kind": "telling",
       "id": "t16"
      }
     }
    ],
    "causedBy": [
     "c21"
    ],
    "shows": "time-conflict 的环：五十天对不上第 22 天到第 51 天"
   },
   {
    "key": "knock",
    "id": "c28",
    "line": "main",
    "order": "aR",
    "text": "林鸢深夜敲门：“我知道你是谁”",
    "certainty": "decided",
    "written": true,
    "chapter": "19",
    "quote": "第五十一天深夜，林鸢看着星瑾说：“我知道你是谁。”",
    "cast": [
     "e4",
     "e2",
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "ku",
      "day": 4,
      "period": "deep",
      "quote": "第五十一天深夜",
      "basis": {
       "kind": "telling",
       "id": "t17"
      }
     }
    ],
    "causedBy": [
     "c23",
     "c24"
    ],
    "shows": "打架的环上的一件"
   },
   {
    "key": "open",
    "id": "c29",
    "line": "main",
    "order": "aS",
    "text": "文化祭清晨，咖啡馆开张，星瑾冲哥哥笑了一下",
    "certainty": "decided",
    "written": true,
    "chapter": "24",
    "quote": "第六十六天清晨，她穿着女仆装收银，冲他笑了一下。",
    "cast": [
     "e2",
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "ku",
      "day": 19,
      "period": "dawn",
      "quote": "第六十六天清晨",
      "basis": {
       "kind": "telling",
       "id": "t18"
      }
     }
    ],
    "causedBy": [],
    "shows": "回溯的切口"
   },
   {
    "key": "alarm",
    "id": "c30",
    "line": "main",
    "order": "aT",
    "text": "灾蚀警报响起，星瑾被穿志愿者马甲的人带走",
    "certainty": "decided",
    "written": true,
    "chapter": "24",
    "quote": "中午，广播里响起警报。人群里有一件志愿者马甲。",
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "ku",
      "day": 19,
      "period": "noon",
      "quote": "中午",
      "basis": {
       "kind": "telling",
       "id": "t19"
      }
     }
    ],
    "causedBy": [
     "c29"
    ],
    "shows": "被抹掉的那段"
   },
   {
    "key": "transform",
    "id": "c31",
    "line": "main",
    "order": "aU",
    "text": "星瑕当着直播镜头变身，冲上钟楼",
    "certainty": "decided",
    "written": true,
    "chapter": "25",
    "quote": "下午，全校的镜头都对着钟楼。他不再藏了。",
    "cast": [
     "e1",
     "e5",
     "e4"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "ku",
      "day": 19,
      "period": "afternoon",
      "quote": "下午",
      "basis": {
       "kind": "telling",
       "id": "t20"
      }
     }
    ],
    "causedBy": [
     "c30"
    ],
    "shows": "被抹掉的那段"
   },
   {
    "key": "fall",
    "id": "c32",
    "line": "main",
    "order": "aV",
    "text": "星瑾从钟楼坠落，星瑕没抓住",
    "certainty": "decided",
    "written": true,
    "chapter": "25",
    "quote": "他没抓住。抱着妹妹，他把时间倒了回去。",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c31",
      "gap": {
       "min": 10,
       "max": 40,
       "unit": "minute"
      },
      "basis": {
       "kind": "inferred",
       "note": "一路打上钟楼的长度"
      }
     }
    ],
    "causedBy": [
     "c31"
    ],
    "shows": "回溯的触发处；推断的依据"
   },
   {
    "key": "leave",
    "id": "c33",
    "line": "main",
    "order": "aW",
    "text": "星瑾办休学，林鸢把兄妹接进安全屋",
    "certainty": "decided",
    "written": false,
    "chapter": null,
    "cast": [
     "e2",
     "e1",
     "e4"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "ku",
      "day": 23,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c32"
    ],
    "shows": "还没讲的拍（建分叉时可复制）"
   },
   {
    "key": "ninth",
    "id": "c34",
    "line": "main",
    "order": "aX",
    "text": "潜入静默所第九层，彗隔着玻璃说“你只剩两道了”",
    "certainty": "decided",
    "written": false,
    "chapter": null,
    "cast": [
     "e1",
     "e3",
     "e4"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c33",
      "gap": {
       "min": 10,
       "max": 10,
       "unit": "day"
      },
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c27",
     "c25"
    ],
    "shows": "还没讲的拍，时间引用另一条未讲拍"
   },
   {
    "key": "hearing",
    "id": "c35",
    "line": "main",
    "order": "aY",
    "text": "听证会上严鹤被当场收押",
    "certainty": "decided",
    "written": false,
    "chapter": "33",
    "cast": [
     "e4",
     "e1"
    ],
    "when": [
     {
      "kind": "before",
      "of": "c36",
      "gap": {
       "min": 10,
       "max": 10,
       "unit": "day"
      },
      "quote": "冬至前十天",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c34"
    ],
    "shows": "细纲已排进第 33 章的计划拍：建分叉的未讲拍预览不列它"
   },
   {
    "key": "solstice",
    "id": "c36",
    "line": "main",
    "order": "aZ",
    "text": "冬至夜，双王醒来",
    "certainty": "decided",
    "written": false,
    "chapter": null,
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "ye",
      "day": 18,
      "period": "night",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c35"
    ]
   },
   {
    "key": "again",
    "id": "c38",
    "line": "l1",
    "order": "aSV",
    "text": "星瑕敲开隔壁的门，当着林鸢的面变身",
    "certainty": "decided",
    "written": true,
    "chapter": "26",
    "quote": "天刚亮，他敲开隔壁的门，把七点零二分的短信念给她听。",
    "cast": [
     "e1",
     "e4"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c29",
      "gap": {
       "min": 0,
       "max": 1,
       "unit": "hour"
      },
      "quote": "天刚亮",
      "basis": {
       "kind": "telling",
       "id": "t23"
      }
     }
    ],
    "causedBy": [],
    "shows": "子线的第一拍"
   },
   {
    "key": "nofall",
    "id": "c39",
    "line": "l1",
    "order": "aSl",
    "text": "警报照旧响起，这一次没有人坠落",
    "certainty": "decided",
    "written": true,
    "chapter": "26",
    "quote": "中午，警报照旧响起。钟楼上只有一个纸人。",
    "cast": [
     "e1",
     "e2",
     "e4",
     "e5"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "ku",
      "day": 19,
      "period": "noon",
      "quote": "中午",
      "basis": {
       "kind": "telling",
       "id": "t24"
      }
     }
    ],
    "causedBy": [
     "c38"
    ]
   },
   {
    "key": "leave-copy",
    "id": "c40",
    "line": "l1",
    "order": null,
    "text": "星瑾办休学，林鸢把兄妹接进安全屋",
    "certainty": "idea",
    "written": false,
    "chapter": null,
    "cast": [
     "e2",
     "e1",
     "e4"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "ku",
      "day": 23,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": []
   },
   {
    "key": "ninth-copy",
    "id": "c41",
    "line": "l1",
    "order": null,
    "text": "潜入静默所第九层，彗隔着玻璃说“你只剩两道了”",
    "certainty": "idea",
    "written": false,
    "chapter": null,
    "cast": [
     "e1",
     "e3",
     "e4"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c40",
      "gap": {
       "min": 10,
       "max": 10,
       "unit": "day"
      },
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": []
   },
   {
    "key": "cold",
    "id": "c43",
    "line": "l2",
    "order": "aEG",
    "text": "星瑾一夜没睡，清晨搬回姨妈家",
    "certainty": "decided",
    "written": true,
    "chapter": "22",
    "quote": "第二天清晨，她收拾好行李，回了姨妈家。",
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c15",
      "gap": {
       "min": 6,
       "max": 12,
       "unit": "hour"
      },
      "quote": "第二天清晨",
      "basis": {
       "kind": "telling",
       "id": "t25"
      }
     }
    ],
    "causedBy": [
     "c15"
    ]
   },
   {
    "key": "van",
    "id": "c44",
    "line": "l2",
    "order": "aEO",
    "text": "葛川以“保护”为名把星瑾带上白车",
    "certainty": "decided",
    "written": true,
    "chapter": "22",
    "quote": "第十天，她上了那辆白车，再也没回学校。",
    "cast": [
     "e2",
     "e5"
    ],
    "when": [
     {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "jin",
      "day": 35,
      "quote": "第十天",
      "basis": {
       "kind": "telling",
       "id": "t26"
      }
     }
    ],
    "causedBy": [
     "c43"
    ],
    "shows": "这条线到此为止（end: stop）"
   }
  ],
  "views": {
   "main": [
    "c1",
    "c2",
    "c3",
    "c4",
    "c5",
    "c6",
    "c7",
    "c8",
    "c9",
    "c10",
    "c11",
    "c12",
    "c13",
    "c14",
    "c15",
    "c42",
    "c16",
    "c17",
    "c18",
    "c19",
    "c20",
    "c21",
    "c22",
    "c23",
    "c24",
    "c25",
    "c26",
    "c27",
    "c28",
    "c29",
    "c30",
    "c31",
    "c32",
    "c37",
    "c33",
    "c34",
    "c35",
    "c36"
   ],
   "l1": [
    "c1",
    "c2",
    "c3",
    "c4",
    "c5",
    "c6",
    "c7",
    "c8",
    "c9",
    "c10",
    "c11",
    "c12",
    "c13",
    "c14",
    "c15",
    "c42",
    "c16",
    "c17",
    "c18",
    "c19",
    "c20",
    "c21",
    "c22",
    "c23",
    "c24",
    "c25",
    "c26",
    "c27",
    "c28",
    "c29",
    "c38",
    "c39",
    "c40",
    "c41"
   ],
   "l2": [
    "c1",
    "c2",
    "c3",
    "c4",
    "c5",
    "c6",
    "c7",
    "c8",
    "c9",
    "c10",
    "c11",
    "c12",
    "c13",
    "c14",
    "c15",
    "c43",
    "c44"
   ]
  },
  "ranges": {
   "main": {
    "c1": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 307624320,
      "hi": 308142719,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "text": "王历593年",
      "from": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      },
      "to": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 307624320,
      "hi": 308142719,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "text": "王历593年",
      "from": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      },
      "to": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      }
     }
    },
    "c2": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 308662560,
      "hi": 309180959,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "text": "王历595年",
      "from": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      },
      "to": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 308662560,
      "hi": 309180959,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "text": "王历595年",
      "from": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      },
      "to": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      }
     }
    },
    "c3": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 311945760,
      "hi": 311947199,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "text": "星纪1年花月12日",
      "from": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      },
      "to": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 311945760,
      "hi": 311947199,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "text": "星纪1年花月12日",
      "from": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      },
      "to": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      }
     }
    },
    "c4": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 314739360,
      "hi": 314740799,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "text": "星纪6年穗月7日",
      "from": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 314739360,
      "hi": 314740799,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "text": "星纪6年穗月7日",
      "from": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      }
     }
    },
    "c5": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 321085380,
      "hi": 321085619,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "text": "星纪18年夜月",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 321085380,
      "hi": 321085619,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "text": "星纪18年夜月",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     }
    },
    "c6": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 321089700,
      "hi": 321100019,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "text": "星纪18年夜月",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322126500,
      "hi": 322656659,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "text": "星纪20年夜月20日至星纪21年夜月29日",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 20
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 29
      }
     }
    },
    "c7": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c8": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 321890400,
      "hi": 322045919,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "text": "星纪20年",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      },
      "to": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 321890400,
      "hi": 322045919,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "text": "星纪20年",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      },
      "to": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      }
     }
    },
    "c9": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c10": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322132620,
      "hi": 322237919,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "星纪20年夜月25日至星纪21年雪月26日",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 25
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "xue",
        "name": "雪月"
       },
       "day": 26
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322132620,
      "hi": 322237919,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "星纪20年夜月25日至星纪21年雪月26日",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 25
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "xue",
        "name": "雪月"
       },
       "day": 26
      }
     }
    },
    "c11": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322486860,
      "hi": 322487039,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322486860,
      "hi": 322487039,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      }
     }
    },
    "c12": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322496940,
      "hi": 322497119,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月26日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322496940,
      "hi": 322497119,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月26日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     }
    },
    "c13": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c14": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322500360,
      "hi": 322500599,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月28日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322500360,
      "hi": 322500599,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月28日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     }
    },
    "c15": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322500600,
      "hi": 322501139,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322500600,
      "hi": 322501139,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     }
    },
    "c16": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322511760,
      "hi": 322511879,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月36日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322511760,
      "hi": 322511879,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月36日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     }
    },
    "c17": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322511760,
      "hi": 322511879,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月36日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322511760,
      "hi": 322511879,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月36日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     }
    },
    "c18": {
     "start": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 0,
      "hi": 0,
      "earliest": {
       "refs": [],
       "total": 0
      },
      "latest": {
       "refs": [],
       "total": 0
      },
      "text": "相对 c18：0 到 0"
     },
     "end": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 0,
      "hi": 0,
      "earliest": {
       "refs": [],
       "total": 0
      },
      "latest": {
       "refs": [],
       "total": 0
      },
      "text": "相对 c18：0 到 0"
     }
    },
    "c19": {
     "start": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 10080,
      "hi": 10080,
      "earliest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "text": "相对 c18：7天 到 7天"
     },
     "end": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 10080,
      "hi": 10080,
      "earliest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "text": "相对 c18：7天 到 7天"
     }
    },
    "c20": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322522200,
      "hi": 322522319,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月7日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "dayNumbers": {
       "first": 18,
       "last": 18,
       "text": "第 18 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322522200,
      "hi": 322522319,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月7日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "dayNumbers": {
       "first": 18,
       "last": 18,
       "text": "第 18 天"
      }
     }
    },
    "c21": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     }
    },
    "c22": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     }
    },
    "c23": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322525080,
      "hi": 322535279,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "text": "星纪21年穗月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "dayNumbers": {
       "first": 20,
       "last": 27,
       "text": "第 20 天到第 27 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322525080,
      "hi": 322535279,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "text": "星纪21年穗月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "dayNumbers": {
       "first": 20,
       "last": 27,
       "text": "第 20 天到第 27 天"
      }
     }
    },
    "c24": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322545600,
      "hi": 322547039,
      "earliest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月24日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      },
      "dayNumbers": {
       "first": 35,
       "last": 35,
       "text": "第 35 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322545600,
      "hi": 322547039,
      "earliest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月24日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      },
      "dayNumbers": {
       "first": 35,
       "last": 35,
       "text": "第 35 天"
      }
     }
    },
    "c25": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322558500,
      "hi": 322558739,
      "earliest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "dayNumbers": {
       "first": 43,
       "last": 44,
       "text": "第 43 天到第 44 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322558500,
      "hi": 322558739,
      "earliest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "dayNumbers": {
       "first": 43,
       "last": 44,
       "text": "第 43 天到第 44 天"
      }
     }
    },
    "c26": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322552800,
      "hi": 322554239,
      "earliest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月29日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      },
      "dayNumbers": {
       "first": 40,
       "last": 40,
       "text": "第 40 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322552800,
      "hi": 322554239,
      "earliest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月29日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      },
      "dayNumbers": {
       "first": 40,
       "last": 40,
       "text": "第 40 天"
      }
     }
    },
    "c27": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     }
    },
    "c28": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     }
    },
    "c29": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322590540,
      "hi": 322590719,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322590540,
      "hi": 322590719,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c30": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322590960,
      "hi": 322591079,
      "earliest": {
       "refs": [
        "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322590960,
      "hi": 322591079,
      "earliest": {
       "refs": [
        "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c31": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322591080,
      "hi": 322591319,
      "earliest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322591080,
      "hi": 322591319,
      "earliest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c32": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322591090,
      "hi": 322591359,
      "earliest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}",
        "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}",
        "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
       ],
       "total": 2
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322591090,
      "hi": 322591359,
      "earliest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}",
        "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}",
        "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
       ],
       "total": 2
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c33": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322596000,
      "hi": 322597439,
      "earliest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":23,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":23,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月23日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 23
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 23
      },
      "dayNumbers": {
       "first": 70,
       "last": 70,
       "text": "第 70 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322596000,
      "hi": 322597439,
      "earliest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":23,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":23,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月23日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 23
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 23
      },
      "dayNumbers": {
       "first": 70,
       "last": 70,
       "text": "第 70 天"
      }
     }
    },
    "c34": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322610400,
      "hi": 322611839,
      "earliest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":23,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"year\":21}",
        "c34|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c33\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":23,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"year\":21}",
        "c34|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c33\"}"
       ],
       "total": 2
      },
      "text": "星纪21年枯月33日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 33
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 33
      },
      "dayNumbers": {
       "first": 80,
       "last": 80,
       "text": "第 80 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322610400,
      "hi": 322611839,
      "earliest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":23,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"year\":21}",
        "c34|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c33\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":23,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"year\":21}",
        "c34|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c33\"}"
       ],
       "total": 2
      },
      "text": "星纪21年枯月33日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 33
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 33
      },
      "dayNumbers": {
       "first": 80,
       "last": 80,
       "text": "第 80 天"
      }
     }
    },
    "c35": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322627440,
      "hi": 322627979,
      "earliest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}",
        "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}",
        "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
       ],
       "total": 2
      },
      "text": "星纪21年夜月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "dayNumbers": {
       "first": 91,
       "last": 92,
       "text": "第 91 天到第 92 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322627440,
      "hi": 322627979,
      "earliest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}",
        "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}",
        "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
       ],
       "total": 2
      },
      "text": "星纪21年夜月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "dayNumbers": {
       "first": 91,
       "last": 92,
       "text": "第 91 天到第 92 天"
      }
     }
    },
    "c36": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322641840,
      "hi": 322642379,
      "earliest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年夜月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "dayNumbers": {
       "first": 101,
       "last": 102,
       "text": "第 101 天到第 102 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322641840,
      "hi": 322642379,
      "earliest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"night\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年夜月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "dayNumbers": {
       "first": 101,
       "last": 102,
       "text": "第 101 天到第 102 天"
      }
     }
    }
   },
   "l1": {
    "c1": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 307624320,
      "hi": 308142719,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "text": "王历593年",
      "from": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      },
      "to": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 307624320,
      "hi": 308142719,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "text": "王历593年",
      "from": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      },
      "to": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      }
     }
    },
    "c2": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 308662560,
      "hi": 309180959,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "text": "王历595年",
      "from": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      },
      "to": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 308662560,
      "hi": 309180959,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "text": "王历595年",
      "from": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      },
      "to": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      }
     }
    },
    "c3": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 311945760,
      "hi": 311947199,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "text": "星纪1年花月12日",
      "from": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      },
      "to": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 311945760,
      "hi": 311947199,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "text": "星纪1年花月12日",
      "from": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      },
      "to": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      }
     }
    },
    "c4": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 314739360,
      "hi": 314740799,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "text": "星纪6年穗月7日",
      "from": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 314739360,
      "hi": 314740799,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "text": "星纪6年穗月7日",
      "from": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      }
     }
    },
    "c5": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 321085380,
      "hi": 321085619,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "text": "星纪18年夜月",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 321085380,
      "hi": 321085619,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "text": "星纪18年夜月",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     }
    },
    "c6": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 321089700,
      "hi": 321100019,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "text": "星纪18年夜月",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322126500,
      "hi": 322656659,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "text": "星纪20年夜月20日至星纪21年夜月29日",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 20
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 29
      }
     }
    },
    "c7": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c8": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 321890400,
      "hi": 322045919,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "text": "星纪20年",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      },
      "to": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 321890400,
      "hi": 322045919,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "text": "星纪20年",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      },
      "to": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      }
     }
    },
    "c9": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c10": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322132620,
      "hi": 322237919,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "星纪20年夜月25日至星纪21年雪月26日",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 25
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "xue",
        "name": "雪月"
       },
       "day": 26
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322132620,
      "hi": 322237919,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "星纪20年夜月25日至星纪21年雪月26日",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 25
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "xue",
        "name": "雪月"
       },
       "day": 26
      }
     }
    },
    "c11": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322486860,
      "hi": 322487039,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322486860,
      "hi": 322487039,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      }
     }
    },
    "c12": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322496940,
      "hi": 322497119,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月26日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322496940,
      "hi": 322497119,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月26日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     }
    },
    "c13": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c14": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322500360,
      "hi": 322500599,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月28日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322500360,
      "hi": 322500599,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月28日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     }
    },
    "c15": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322500600,
      "hi": 322501139,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322500600,
      "hi": 322501139,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     }
    },
    "c16": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322511760,
      "hi": 322511879,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月36日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322511760,
      "hi": 322511879,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月36日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     }
    },
    "c17": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322511760,
      "hi": 322511879,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月36日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322511760,
      "hi": 322511879,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月36日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 36
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     }
    },
    "c18": {
     "start": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 0,
      "hi": 0,
      "earliest": {
       "refs": [],
       "total": 0
      },
      "latest": {
       "refs": [],
       "total": 0
      },
      "text": "相对 c18：0 到 0"
     },
     "end": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 0,
      "hi": 0,
      "earliest": {
       "refs": [],
       "total": 0
      },
      "latest": {
       "refs": [],
       "total": 0
      },
      "text": "相对 c18：0 到 0"
     }
    },
    "c19": {
     "start": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 10080,
      "hi": 10080,
      "earliest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "text": "相对 c18：7天 到 7天"
     },
     "end": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 10080,
      "hi": 10080,
      "earliest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "text": "相对 c18：7天 到 7天"
     }
    },
    "c20": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322522200,
      "hi": 322522319,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月7日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "dayNumbers": {
       "first": 18,
       "last": 18,
       "text": "第 18 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322522200,
      "hi": 322522319,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月7日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "dayNumbers": {
       "first": 18,
       "last": 18,
       "text": "第 18 天"
      }
     }
    },
    "c21": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     }
    },
    "c22": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     }
    },
    "c23": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322525080,
      "hi": 322535279,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "text": "星纪21年穗月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "dayNumbers": {
       "first": 20,
       "last": 27,
       "text": "第 20 天到第 27 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322525080,
      "hi": 322535279,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "text": "星纪21年穗月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "dayNumbers": {
       "first": 20,
       "last": 27,
       "text": "第 20 天到第 27 天"
      }
     }
    },
    "c24": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322545600,
      "hi": 322547039,
      "earliest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月24日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      },
      "dayNumbers": {
       "first": 35,
       "last": 35,
       "text": "第 35 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322545600,
      "hi": 322547039,
      "earliest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月24日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      },
      "dayNumbers": {
       "first": 35,
       "last": 35,
       "text": "第 35 天"
      }
     }
    },
    "c25": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322558500,
      "hi": 322558739,
      "earliest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "dayNumbers": {
       "first": 43,
       "last": 44,
       "text": "第 43 天到第 44 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322558500,
      "hi": 322558739,
      "earliest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "dayNumbers": {
       "first": 43,
       "last": 44,
       "text": "第 43 天到第 44 天"
      }
     }
    },
    "c26": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322552800,
      "hi": 322554239,
      "earliest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月29日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      },
      "dayNumbers": {
       "first": 40,
       "last": 40,
       "text": "第 40 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322552800,
      "hi": 322554239,
      "earliest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年穗月29日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      },
      "dayNumbers": {
       "first": 40,
       "last": 40,
       "text": "第 40 天"
      }
     }
    },
    "c27": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     }
    },
    "c28": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ]
     }
    },
    "c29": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322590540,
      "hi": 322590719,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322590540,
      "hi": 322590719,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c38": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322590540,
      "hi": 322590779,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}",
        "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}",
        "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
       ],
       "total": 2
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322590540,
      "hi": 322590779,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}",
        "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}",
        "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
       ],
       "total": 2
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c39": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322590960,
      "hi": 322591079,
      "earliest": {
       "refs": [
        "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322590960,
      "hi": 322591079,
      "earliest": {
       "refs": [
        "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年枯月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c40": {
     "start": {
      "state": "unconstrained"
     }
    },
    "c41": {
     "start": {
      "state": "unconstrained"
     }
    }
   },
   "l2": {
    "c1": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 307624320,
      "hi": 308142719,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "text": "王历593年",
      "from": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      },
      "to": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 307624320,
      "hi": 308142719,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}"
       ],
       "total": 1
      },
      "text": "王历593年",
      "from": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      },
      "to": {
       "year": 593,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 593
       }
      }
     }
    },
    "c2": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 308662560,
      "hi": 309180959,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "text": "王历595年",
      "from": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      },
      "to": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 308662560,
      "hi": 309180959,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}"
       ],
       "total": 1
      },
      "text": "王历595年",
      "from": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      },
      "to": {
       "year": 595,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 595
       }
      }
     }
    },
    "c3": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 311945760,
      "hi": 311947199,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "text": "星纪1年花月12日",
      "from": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      },
      "to": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 311945760,
      "hi": 311947199,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}"
       ],
       "total": 1
      },
      "text": "星纪1年花月12日",
      "from": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      },
      "to": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "hua",
        "name": "花月"
       },
       "day": 12
      }
     }
    },
    "c4": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 314739360,
      "hi": 314740799,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "text": "星纪6年穗月7日",
      "from": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 314739360,
      "hi": 314740799,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}"
       ],
       "total": 1
      },
      "text": "星纪6年穗月7日",
      "from": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      }
     }
    },
    "c5": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 321085380,
      "hi": 321085619,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "text": "星纪18年夜月",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 321085380,
      "hi": 321085619,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}"
       ],
       "total": 1
      },
      "text": "星纪18年夜月",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     }
    },
    "c6": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 321089700,
      "hi": 321100019,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "text": "星纪18年夜月",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322126500,
      "hi": 322656659,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "text": "星纪20年夜月20日至星纪21年夜月29日",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 20
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 29
      }
     }
    },
    "c7": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c8": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 321890400,
      "hi": 322045919,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "text": "星纪20年",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      },
      "to": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 321890400,
      "hi": 322045919,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}"
       ],
       "total": 1
      },
      "text": "星纪20年",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      },
      "to": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      }
     }
    },
    "c9": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c10": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322132620,
      "hi": 322237919,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "星纪20年夜月25日至星纪21年雪月26日",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 25
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "xue",
        "name": "雪月"
       },
       "day": 26
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322132620,
      "hi": 322237919,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "星纪20年夜月25日至星纪21年雪月26日",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 25
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "xue",
        "name": "雪月"
       },
       "day": 26
      }
     }
    },
    "c11": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322486860,
      "hi": 322487039,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322486860,
      "hi": 322487039,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月19日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 19
      }
     }
    },
    "c12": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322496940,
      "hi": 322497119,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月26日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322496940,
      "hi": 322497119,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月26日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 26
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     }
    },
    "c13": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c14": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322500360,
      "hi": 322500599,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月28日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322500360,
      "hi": 322500599,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月28日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 28
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     }
    },
    "c15": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322500600,
      "hi": 322501139,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322500600,
      "hi": 322501139,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "星纪21年金月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     }
    },
    "c43": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322500960,
      "hi": 322501859,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
        "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
        "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
       ],
       "total": 3
      },
      "text": "星纪21年金月29日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 29
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 29
      },
      "dayNumbers": {
       "first": 4,
       "last": 4,
       "text": "第 4 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322500960,
      "hi": 322501859,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
        "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
        "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
       ],
       "total": 3
      },
      "text": "星纪21年金月29日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 29
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 29
      },
      "dayNumbers": {
       "first": 4,
       "last": 4,
       "text": "第 4 天"
      }
     }
    },
    "c44": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 322509600,
      "hi": 322511039,
      "earliest": {
       "refs": [
        "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":35,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"第十天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":35,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"第十天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月35日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 35
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 35
      },
      "dayNumbers": {
       "first": 10,
       "last": 10,
       "text": "第 10 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 322509600,
      "hi": 322511039,
      "earliest": {
       "refs": [
        "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":35,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"第十天\",\"year\":21}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":35,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"第十天\",\"year\":21}"
       ],
       "total": 1
      },
      "text": "星纪21年金月35日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 35
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       },
       "day": 35
      },
      "dayNumbers": {
       "first": 10,
       "last": 10,
       "text": "第 10 天"
      }
     }
    }
   }
  },
  "ages": {
   "main": {
    "c1": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c2": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c3": {
     "e1": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c4": {
     "e1": {
      "text": "5 岁",
      "kind": "years",
      "min": 5,
      "max": 5
     },
     "e2": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c5": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c6": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c7": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c8": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "13 到 14 岁",
      "kind": "years",
      "min": 13,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c9": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c10": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c11": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c12": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c13": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c14": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c15": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c16": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c17": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c18": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c19": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c20": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c21": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c22": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c23": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c24": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "26 到 28 岁",
      "kind": "years",
      "min": 26,
      "max": 28,
      "disagree": true,
      "hint": "time-age-disagree"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c25": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c26": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c27": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c28": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c29": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c30": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c31": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c32": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c33": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c34": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c35": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c36": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    }
   },
   "l1": {
    "c1": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c2": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c3": {
     "e1": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c4": {
     "e1": {
      "text": "5 岁",
      "kind": "years",
      "min": 5,
      "max": 5
     },
     "e2": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c5": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c6": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c7": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c8": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "13 到 14 岁",
      "kind": "years",
      "min": 13,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c9": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c10": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c11": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c12": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c13": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c14": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c15": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c16": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c17": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c18": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c19": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c20": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c21": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c22": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c23": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c24": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "26 到 28 岁",
      "kind": "years",
      "min": 26,
      "max": 28,
      "disagree": true,
      "hint": "time-age-disagree"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c25": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c26": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c27": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c28": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c29": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c38": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c39": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c40": {
     "e1": {
      "text": null,
      "code": "not-found"
     },
     "e2": {
      "text": null,
      "code": "not-found"
     },
     "e3": {
      "text": null,
      "code": "not-found"
     },
     "e4": {
      "text": null,
      "code": "not-found"
     },
     "e5": {
      "text": null,
      "code": "not-found"
     }
    },
    "c41": {
     "e1": {
      "text": null,
      "code": "not-found"
     },
     "e2": {
      "text": null,
      "code": "not-found"
     },
     "e3": {
      "text": null,
      "code": "not-found"
     },
     "e4": {
      "text": null,
      "code": "not-found"
     },
     "e5": {
      "text": null,
      "code": "not-found"
     }
    }
   },
   "l2": {
    "c1": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c2": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c3": {
     "e1": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c4": {
     "e1": {
      "text": "5 岁",
      "kind": "years",
      "min": 5,
      "max": 5
     },
     "e2": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c5": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c6": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c7": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c8": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "13 到 14 岁",
      "kind": "years",
      "min": 13,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c9": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c10": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c11": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c12": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c13": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c14": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c15": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c43": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c44": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    }
   }
  },
  "browse": {
   "top": {
    "kind": "browse",
    "units": [
     {
      "key": "wang",
      "lo": 518400,
      "hi": 311774399,
      "sure": 2,
      "maybe": 0,
      "text": "王历1年霜月1日至王历600年夜月36日",
      "from": {
       "year": 1,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 1
       },
       "month": {
        "id": "shuang",
        "name": "霜月"
       },
       "day": 1
      },
      "to": {
       "year": 600,
       "era": {
        "id": "wang",
        "name": "王历",
        "year": 600
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       },
       "day": 36
      }
     },
     {
      "key": "xing",
      "lo": 311774400,
      "hi": null,
      "sure": 25,
      "maybe": 0,
      "text": "星纪1年霜月1日之后",
      "from": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       },
       "month": {
        "id": "shuang",
        "name": "霜月"
       },
       "day": 1
      }
     }
    ],
    "total": 2,
    "items": [
     {
      "change": "c1",
      "sure": true
     },
     {
      "change": "c2",
      "sure": true
     },
     {
      "change": "c3",
      "sure": true
     },
     {
      "change": "c4",
      "sure": true
     },
     {
      "change": "c5",
      "sure": true
     },
     {
      "change": "c6",
      "sure": true
     },
     {
      "change": "c8",
      "sure": true
     },
     {
      "change": "c10",
      "sure": true
     },
     {
      "change": "c11",
      "sure": true
     },
     {
      "change": "c12",
      "sure": true
     },
     {
      "change": "c14",
      "sure": true
     },
     {
      "change": "c15",
      "sure": true
     },
     {
      "change": "c16",
      "sure": true
     },
     {
      "change": "c17",
      "sure": true
     },
     {
      "change": "c20",
      "sure": true
     },
     {
      "change": "c23",
      "sure": true
     },
     {
      "change": "c24",
      "sure": true
     },
     {
      "change": "c25",
      "sure": true
     },
     {
      "change": "c26",
      "sure": true
     },
     {
      "change": "c29",
      "sure": true
     },
     {
      "change": "c30",
      "sure": true
     },
     {
      "change": "c31",
      "sure": true
     },
     {
      "change": "c32",
      "sure": true
     },
     {
      "change": "c33",
      "sure": true
     },
     {
      "change": "c34",
      "sure": true
     },
     {
      "change": "c35",
      "sure": true
     },
     {
      "change": "c36",
      "sure": true
     }
    ]
   },
   "era": {
    "kind": "browse",
    "units": [
     {
      "key": 601,
      "lo": 311774400,
      "hi": 312292799,
      "sure": 1,
      "maybe": 0,
      "text": "星纪1年",
      "from": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       }
      },
      "to": {
       "year": 601,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 1
       }
      }
     },
     {
      "key": 606,
      "lo": 314367840,
      "hi": 314887679,
      "sure": 1,
      "maybe": 0,
      "text": "星纪6年",
      "from": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       }
      },
      "to": {
       "year": 606,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 6
       }
      }
     },
     {
      "key": 618,
      "lo": 320592960,
      "hi": 321112799,
      "sure": 2,
      "maybe": 0,
      "text": "星纪18年",
      "from": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       }
      },
      "to": {
       "year": 618,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 18
       }
      }
     },
     {
      "key": 620,
      "lo": 321631200,
      "hi": 322149599,
      "sure": 1,
      "maybe": 1,
      "text": "星纪20年",
      "from": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      },
      "to": {
       "year": 620,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 20
       }
      }
     },
     {
      "key": 621,
      "lo": 322149600,
      "hi": 322667999,
      "sure": 19,
      "maybe": 1,
      "text": "星纪21年",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       }
      }
     }
    ],
    "total": 5,
    "items": [
     {
      "change": "c1",
      "sure": true
     },
     {
      "change": "c2",
      "sure": true
     },
     {
      "change": "c3",
      "sure": true
     },
     {
      "change": "c4",
      "sure": true
     },
     {
      "change": "c5",
      "sure": true
     },
     {
      "change": "c6",
      "sure": true
     },
     {
      "change": "c8",
      "sure": true
     },
     {
      "change": "c10",
      "sure": true
     },
     {
      "change": "c11",
      "sure": true
     },
     {
      "change": "c12",
      "sure": true
     },
     {
      "change": "c14",
      "sure": true
     },
     {
      "change": "c15",
      "sure": true
     },
     {
      "change": "c16",
      "sure": true
     },
     {
      "change": "c17",
      "sure": true
     },
     {
      "change": "c20",
      "sure": true
     },
     {
      "change": "c23",
      "sure": true
     },
     {
      "change": "c24",
      "sure": true
     },
     {
      "change": "c25",
      "sure": true
     },
     {
      "change": "c26",
      "sure": true
     },
     {
      "change": "c29",
      "sure": true
     },
     {
      "change": "c30",
      "sure": true
     },
     {
      "change": "c31",
      "sure": true
     },
     {
      "change": "c32",
      "sure": true
     },
     {
      "change": "c33",
      "sure": true
     },
     {
      "change": "c34",
      "sure": true
     },
     {
      "change": "c35",
      "sure": true
     },
     {
      "change": "c36",
      "sure": true
     }
    ]
   },
   "year": {
    "kind": "browse",
    "units": [
     {
      "key": 0,
      "lo": 322149600,
      "hi": 322201439,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年霜月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "shuang",
        "name": "霜月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "shuang",
        "name": "霜月"
       }
      }
     },
     {
      "key": 1,
      "lo": 322201440,
      "hi": 322253279,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年雪月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "xue",
        "name": "雪月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "xue",
        "name": "雪月"
       }
      }
     },
     {
      "key": 6,
      "lo": 322460640,
      "hi": 322512479,
      "sure": 6,
      "maybe": 0,
      "text": "星纪21年金月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "jin",
        "name": "金月"
       }
      }
     },
     {
      "key": 7,
      "lo": 322512480,
      "hi": 322564319,
      "sure": 5,
      "maybe": 0,
      "text": "星纪21年穗月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       }
      }
     },
     {
      "key": 8,
      "lo": 322564320,
      "hi": 322616159,
      "sure": 6,
      "maybe": 0,
      "text": "星纪21年枯月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ku",
        "name": "枯月"
       }
      }
     },
     {
      "key": 9,
      "lo": 322616160,
      "hi": 322667999,
      "sure": 2,
      "maybe": 0,
      "text": "星纪21年夜月",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "ye",
        "name": "夜月"
       }
      }
     }
    ],
    "total": 6,
    "items": [
     {
      "change": "c11",
      "sure": true
     },
     {
      "change": "c12",
      "sure": true
     },
     {
      "change": "c14",
      "sure": true
     },
     {
      "change": "c15",
      "sure": true
     },
     {
      "change": "c16",
      "sure": true
     },
     {
      "change": "c17",
      "sure": true
     },
     {
      "change": "c20",
      "sure": true
     },
     {
      "change": "c23",
      "sure": true
     },
     {
      "change": "c24",
      "sure": true
     },
     {
      "change": "c25",
      "sure": true
     },
     {
      "change": "c26",
      "sure": true
     },
     {
      "change": "c29",
      "sure": true
     },
     {
      "change": "c30",
      "sure": true
     },
     {
      "change": "c31",
      "sure": true
     },
     {
      "change": "c32",
      "sure": true
     },
     {
      "change": "c33",
      "sure": true
     },
     {
      "change": "c34",
      "sure": true
     },
     {
      "change": "c35",
      "sure": true
     },
     {
      "change": "c36",
      "sure": true
     },
     {
      "change": "c10",
      "sure": false
     }
    ]
   },
   "month": {
    "kind": "browse",
    "units": [
     {
      "key": 7,
      "lo": 322521120,
      "hi": 322522559,
      "sure": 1,
      "maybe": 0,
      "text": "星纪21年穗月7日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 7
      }
     },
     {
      "key": 9,
      "lo": 322524000,
      "hi": 322525439,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月9日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 9
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 9
      }
     },
     {
      "key": 10,
      "lo": 322525440,
      "hi": 322526879,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月10日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 10
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 10
      }
     },
     {
      "key": 11,
      "lo": 322526880,
      "hi": 322528319,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月11日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 11
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 11
      }
     },
     {
      "key": 12,
      "lo": 322528320,
      "hi": 322529759,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月12日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 12
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 12
      }
     },
     {
      "key": 13,
      "lo": 322529760,
      "hi": 322531199,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月13日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 13
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 13
      }
     },
     {
      "key": 14,
      "lo": 322531200,
      "hi": 322532639,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月14日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 14
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 14
      }
     },
     {
      "key": 15,
      "lo": 322532640,
      "hi": 322534079,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月15日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 15
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 15
      }
     },
     {
      "key": 16,
      "lo": 322534080,
      "hi": 322535519,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月16日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 16
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 16
      }
     },
     {
      "key": 24,
      "lo": 322545600,
      "hi": 322547039,
      "sure": 1,
      "maybe": 0,
      "text": "星纪21年穗月24日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 24
      }
     },
     {
      "key": 29,
      "lo": 322552800,
      "hi": 322554239,
      "sure": 1,
      "maybe": 0,
      "text": "星纪21年穗月29日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 29
      }
     },
     {
      "key": 32,
      "lo": 322557120,
      "hi": 322558559,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月32日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 32
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 32
      }
     },
     {
      "key": 33,
      "lo": 322558560,
      "hi": 322559999,
      "sure": 0,
      "maybe": 1,
      "text": "星纪21年穗月33日",
      "from": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 33
      },
      "to": {
       "year": 621,
       "era": {
        "id": "xing",
        "name": "星纪",
        "year": 21
       },
       "month": {
        "id": "sui",
        "name": "穗月"
       },
       "day": 33
      }
     }
    ],
    "total": 13,
    "items": [
     {
      "change": "c20",
      "sure": true
     },
     {
      "change": "c23",
      "sure": true
     },
     {
      "change": "c24",
      "sure": true
     },
     {
      "change": "c25",
      "sure": true
     },
     {
      "change": "c26",
      "sure": true
     }
    ]
   }
  },
  "between": [
   {
    "a": "c11",
    "b": "c12",
    "kind": "between",
    "state": "ok",
    "lo": 10080,
    "hi": 10080,
    "text": "7天 到 7天"
   },
   {
    "a": "c5",
    "b": "c12",
    "kind": "between",
    "state": "ok",
    "lo": 1411321,
    "hi": 1411739,
    "text": "980天2时1分 到 980天8时59分"
   },
   {
    "a": "c18",
    "b": "c19",
    "kind": "between",
    "state": "ok",
    "lo": 10080,
    "hi": 10080,
    "text": "7天 到 7天"
   },
   {
    "a": "c29",
    "b": "c32",
    "kind": "between",
    "state": "ok",
    "lo": 371,
    "hi": 819,
    "text": "6时11分 到 13时39分"
   }
  ],
  "calendarSummary": {
   "kind": "calendar",
   "unit": "minute",
   "months": [
    {
     "id": "shuang",
     "name": "霜月",
     "days": 36
    },
    {
     "id": "xue",
     "name": "雪月",
     "days": 36
    },
    {
     "id": "rong",
     "name": "融月",
     "days": 36
    },
    {
     "id": "hua",
     "name": "花月",
     "days": 36
    },
    {
     "id": "yu",
     "name": "雨月",
     "days": 36
    },
    {
     "id": "yan",
     "name": "炎月",
     "days": 36
    },
    {
     "id": "jin",
     "name": "金月",
     "days": 36
    },
    {
     "id": "sui",
     "name": "穗月",
     "days": 36
    },
    {
     "id": "ku",
     "name": "枯月",
     "days": 36
    },
    {
     "id": "ye",
     "name": "夜月",
     "days": 36
    }
   ],
   "eras": [
    {
     "id": "wang",
     "name": "王历",
     "start": 1
    },
    {
     "id": "xing",
     "name": "星纪",
     "start": 601
    }
   ],
   "periods": [
    {
     "id": "dawn",
     "name": "清晨",
     "from": 5,
     "to": 8
    },
    {
     "id": "morning",
     "name": "上午",
     "from": 8,
     "to": 12
    },
    {
     "id": "noon",
     "name": "中午",
     "from": 12,
     "to": 14
    },
    {
     "id": "afternoon",
     "name": "下午",
     "from": 14,
     "to": 18
    },
    {
     "id": "dusk",
     "name": "傍晚",
     "from": 18,
     "to": 20
    },
    {
     "id": "night",
     "name": "夜里",
     "from": 20,
     "to": 5
    },
    {
     "id": "deep",
     "name": "深夜",
     "from": 23,
     "to": 3
    }
   ],
   "words": {
    "几天": {
     "min": 2,
     "max": 9,
     "unit": "day"
    },
    "几个月": {
     "min": 2,
     "max": 11,
     "unit": "month"
    },
    "几年": {
     "min": 2,
     "max": 9,
     "unit": "year"
    },
    "不久": {
     "min": 0,
     "max": 7,
     "unit": "day"
    },
    "多年": {
     "min": 5,
     "unit": "year"
    }
   },
   "approx": {
    "year": 1,
    "month": 1,
    "day": 1,
    "hour": 1
   }
  },
  "lines": {
   "summary": [
    {
     "id": "l1",
     "name": "第二次的清晨",
     "parent": "main",
     "fork": "c37",
     "type": "rollback",
     "who": "e1",
     "cut": "c29",
     "trigger": "c32",
     "exists": true,
     "unbuildable": null,
     "built": true,
     "resident": false
    },
    {
     "id": "l2",
     "name": "如果那晚他没有开口",
     "parent": "main",
     "fork": "c42",
     "type": "if",
     "cut": "c15",
     "exists": true,
     "unbuildable": null,
     "built": true,
     "resident": false
    }
   ],
   "forks": {
    "l1": {
     "id": "c37",
     "at": "aVV",
     "text": "星瑕把时间倒回文化祭的清晨",
     "line": "l1",
     "name": "第二次的清晨",
     "parent": "main",
     "cut": "c29",
     "trigger": "c32",
     "back": {
      "min": 8,
      "max": 10,
      "unit": "hour"
     },
     "type": "rollback",
     "who": "e1",
     "carry": [
      {
       "entry": "e1",
       "path": "know.知情"
      },
      {
       "entry": "e1",
       "path": "panel.裂纹"
      }
     ]
    },
    "l2": {
     "id": "c42",
     "at": "aEV",
     "text": "如果那晚他什么都没说",
     "line": "l2",
     "name": "如果那晚他没有开口",
     "parent": "main",
     "cut": "c15",
     "type": "if",
     "carry": [],
     "end": "stop",
     "endAt": "c44"
    }
   },
   "wiped": {
    "l1": [
     "c30",
     "c31",
     "c32"
    ]
   },
   "untoldPreview": {
    "l1": [
     "c33",
     "c34",
     "c36"
    ],
    "l2": [
     "c37",
     "c33",
     "c34",
     "c36"
    ]
   },
   "copied": {
    "l1": [
     {
      "from": "c33",
      "to": "c40"
     },
     {
      "from": "c34",
      "to": "c41"
     }
    ]
   }
  },
  "pending": {
   "main": [
    {
     "kind": "time-invalid",
     "change": "c9",
     "statement": "c9|{\"basis\":{\"kind\":\"author\"},\"day\":37,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"quote\":\"旧历书上的最后一天\",\"year\":20}",
     "reason": "day-out-of-range",
     "details": [
      {
       "change": "c9",
       "text": "彗在 03 号空壳里录下证词",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "day": 37,
        "era": "xing",
        "kind": "date",
        "month": "ye",
        "quote": "旧历书上的最后一天",
        "year": 20
       },
       "quote": "旧历书上的最后一天"
      }
     ]
    },
    {
     "kind": "time-conflict",
     "statements": [
      "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
      "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
     ],
     "changes": [
      "c21",
      "c27",
      "c28"
     ],
     "details": [
      {
       "change": "c21",
       "text": "二队查封彗的工作室，彗被带走",
       "statement": {
        "basis": {
         "id": "t10",
         "kind": "telling"
        },
        "day": 11,
        "era": "xing",
        "kind": "date",
        "month": "sui",
        "period": "night",
        "quote": "第二十二天的雨夜",
        "year": 21
       },
       "quote": "第二十二天的雨夜"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 12,
         "min": 0,
         "unit": "hour"
        },
        "kind": "before",
        "of": "c28",
        "quote": "当天夜里，林鸢敲了门"
       },
       "quote": "当天夜里，林鸢敲了门"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 50,
         "min": 50,
         "unit": "day"
        },
        "kind": "after",
        "of": "c21",
        "quote": "彗被带走整整五十天"
       },
       "quote": "彗被带走整整五十天"
      },
      {
       "change": "c28",
       "text": "林鸢深夜敲门：“我知道你是谁”",
       "statement": {
        "basis": {
         "id": "t17",
         "kind": "telling"
        },
        "day": 4,
        "era": "xing",
        "kind": "date",
        "month": "ku",
        "period": "deep",
        "quote": "第五十一天深夜",
        "year": 21
       },
       "quote": "第五十一天深夜"
      }
     ]
    },
    {
     "kind": "time-placement-mismatch",
     "change": "c26",
     "partner": "c25",
     "count": 1,
     "criterion": "range"
    }
   ],
   "l1": [
    {
     "kind": "time-invalid",
     "change": "c9",
     "statement": "c9|{\"basis\":{\"kind\":\"author\"},\"day\":37,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"quote\":\"旧历书上的最后一天\",\"year\":20}",
     "reason": "day-out-of-range",
     "details": [
      {
       "change": "c9",
       "text": "彗在 03 号空壳里录下证词",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "day": 37,
        "era": "xing",
        "kind": "date",
        "month": "ye",
        "quote": "旧历书上的最后一天",
        "year": 20
       },
       "quote": "旧历书上的最后一天"
      }
     ]
    },
    {
     "kind": "time-conflict",
     "statements": [
      "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
      "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
     ],
     "changes": [
      "c21",
      "c27",
      "c28"
     ],
     "details": [
      {
       "change": "c21",
       "text": "二队查封彗的工作室，彗被带走",
       "statement": {
        "basis": {
         "id": "t10",
         "kind": "telling"
        },
        "day": 11,
        "era": "xing",
        "kind": "date",
        "month": "sui",
        "period": "night",
        "quote": "第二十二天的雨夜",
        "year": 21
       },
       "quote": "第二十二天的雨夜"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 12,
         "min": 0,
         "unit": "hour"
        },
        "kind": "before",
        "of": "c28",
        "quote": "当天夜里，林鸢敲了门"
       },
       "quote": "当天夜里，林鸢敲了门"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 50,
         "min": 50,
         "unit": "day"
        },
        "kind": "after",
        "of": "c21",
        "quote": "彗被带走整整五十天"
       },
       "quote": "彗被带走整整五十天"
      },
      {
       "change": "c28",
       "text": "林鸢深夜敲门：“我知道你是谁”",
       "statement": {
        "basis": {
         "id": "t17",
         "kind": "telling"
        },
        "day": 4,
        "era": "xing",
        "kind": "date",
        "month": "ku",
        "period": "deep",
        "quote": "第五十一天深夜",
        "year": 21
       },
       "quote": "第五十一天深夜"
      }
     ]
    },
    {
     "kind": "time-placement-mismatch",
     "change": "c26",
     "partner": "c25",
     "count": 1,
     "criterion": "range"
    }
   ],
   "l2": [
    {
     "kind": "time-invalid",
     "change": "c9",
     "statement": "c9|{\"basis\":{\"kind\":\"author\"},\"day\":37,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"quote\":\"旧历书上的最后一天\",\"year\":20}",
     "reason": "day-out-of-range",
     "details": [
      {
       "change": "c9",
       "text": "彗在 03 号空壳里录下证词",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "day": 37,
        "era": "xing",
        "kind": "date",
        "month": "ye",
        "quote": "旧历书上的最后一天",
        "year": 20
       },
       "quote": "旧历书上的最后一天"
      }
     ]
    }
   ]
  },
  "calendarEdit": {
   "before": {
    "version": 1,
    "unit": "minute",
    "hoursPerDay": 24,
    "minutesPerHour": 60,
    "months": [
     {
      "id": "shuang",
      "name": "霜月",
      "days": 36
     },
     {
      "id": "xue",
      "name": "雪月",
      "days": 36
     },
     {
      "id": "rong",
      "name": "融月",
      "days": 36
     },
     {
      "id": "hua",
      "name": "花月",
      "days": 36
     },
     {
      "id": "yu",
      "name": "雨月",
      "days": 36
     },
     {
      "id": "yan",
      "name": "炎月",
      "days": 36
     },
     {
      "id": "jin",
      "name": "金月",
      "days": 36
     },
     {
      "id": "sui",
      "name": "穗月",
      "days": 36
     },
     {
      "id": "ku",
      "name": "枯月",
      "days": 36
     },
     {
      "id": "ye",
      "name": "夜月",
      "days": 37
     }
    ],
    "leap": [
     {
      "every": 4,
      "offset": 2,
      "months": {
       "ye": 38
      }
     }
    ],
    "eras": [
     {
      "id": "wang",
      "name": "王历",
      "start": 1
     },
     {
      "id": "xing",
      "name": "星纪",
      "start": 601
     }
    ],
    "periods": [
     {
      "id": "dawn",
      "name": "清晨",
      "from": 5,
      "to": 8
     },
     {
      "id": "morning",
      "name": "上午",
      "from": 8,
      "to": 12
     },
     {
      "id": "noon",
      "name": "中午",
      "from": 12,
      "to": 14
     },
     {
      "id": "afternoon",
      "name": "下午",
      "from": 14,
      "to": 18
     },
     {
      "id": "dusk",
      "name": "傍晚",
      "from": 18,
      "to": 20
     },
     {
      "id": "night",
      "name": "夜里",
      "from": 20,
      "to": 5
     },
     {
      "id": "deep",
      "name": "深夜",
      "from": 23,
      "to": 3
     }
    ]
   },
   "pendingBefore": [
    {
     "kind": "time-conflict",
     "statements": [
      "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
      "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
     ],
     "changes": [
      "c21",
      "c27",
      "c28"
     ],
     "details": [
      {
       "change": "c21",
       "text": "二队查封彗的工作室，彗被带走",
       "statement": {
        "basis": {
         "id": "t10",
         "kind": "telling"
        },
        "day": 11,
        "era": "xing",
        "kind": "date",
        "month": "sui",
        "period": "night",
        "quote": "第二十二天的雨夜",
        "year": 21
       },
       "quote": "第二十二天的雨夜"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 12,
         "min": 0,
         "unit": "hour"
        },
        "kind": "before",
        "of": "c28",
        "quote": "当天夜里，林鸢敲了门"
       },
       "quote": "当天夜里，林鸢敲了门"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 50,
         "min": 50,
         "unit": "day"
        },
        "kind": "after",
        "of": "c21",
        "quote": "彗被带走整整五十天"
       },
       "quote": "彗被带走整整五十天"
      },
      {
       "change": "c28",
       "text": "林鸢深夜敲门：“我知道你是谁”",
       "statement": {
        "basis": {
         "id": "t17",
         "kind": "telling"
        },
        "day": 4,
        "era": "xing",
        "kind": "date",
        "month": "ku",
        "period": "deep",
        "quote": "第五十一天深夜",
        "year": 21
       },
       "quote": "第五十一天深夜"
      }
     ]
    },
    {
     "kind": "time-placement-mismatch",
     "change": "c26",
     "partner": "c25",
     "count": 1,
     "criterion": "range"
    }
   ],
   "switchToGregorian": [
    {
     "kind": "time-invalid",
     "change": "c1",
     "statement": "c1|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"year\":593}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c1",
       "text": "彗出生",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "era": "wang",
        "kind": "date",
        "year": 593
       },
       "quote": null
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c2",
     "statement": "c2|{\"basis\":{\"kind\":\"author\"},\"era\":\"wang\",\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":595}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c2",
       "text": "彗出生（总局档案上的年份）",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "era": "wang",
        "kind": "date",
        "quote": "档案登记的出生年份",
        "year": 595
       },
       "quote": "档案登记的出生年份"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c3",
     "statement": "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"hua\",\"year\":1}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c3",
       "text": "星瑕出生",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "day": 12,
        "era": "xing",
        "kind": "date",
        "month": "hua",
        "year": 1
       },
       "quote": null
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c4",
     "statement": "c4|{\"basis\":{\"kind\":\"author\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"year\":6}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c4",
       "text": "星瑾出生",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "day": 7,
        "era": "xing",
        "kind": "date",
        "month": "sui",
        "year": 6
       },
       "quote": null
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c5",
     "statement": "c5|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":18}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c5",
       "text": "冬至夜，父母失控，南城半城塌陷",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "day": 18,
        "era": "xing",
        "kind": "date",
        "month": "ye",
        "period": "deep",
        "quote": "三年前冬至夜",
        "year": 18
       },
       "quote": "三年前冬至夜"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c8",
     "statement": "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"quote\":\"大概去年秋天\",\"year\":20}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c8",
       "text": "严鹤安了罪名，星瑕被软禁进静默所",
       "statement": {
        "approx": true,
        "basis": {
         "kind": "author"
        },
        "era": "xing",
        "kind": "date",
        "month": "jin",
        "quote": "大概去年秋天",
        "year": 20
       },
       "quote": "大概去年秋天"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c9",
     "statement": "c9|{\"basis\":{\"kind\":\"author\"},\"day\":37,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ye\",\"quote\":\"旧历书上的最后一天\",\"year\":20}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c9",
       "text": "彗在 03 号空壳里录下证词",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "day": 37,
        "era": "xing",
        "kind": "date",
        "month": "ye",
        "quote": "旧历书上的最后一天",
        "year": 20
       },
       "quote": "旧历书上的最后一天"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c12",
     "statement": "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":26,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"dawn\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c12",
       "text": "早餐，星瑾不吃煎蛋，出门上学",
       "statement": {
        "basis": {
         "id": "t1",
         "kind": "telling"
        },
        "day": 26,
        "era": "xing",
        "kind": "date",
        "month": "jin",
        "period": "dawn",
        "year": 21
       },
       "quote": null
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c14",
     "statement": "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":28,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c14",
       "text": "星瑕办了张卡，存进两万给妹妹",
       "statement": {
        "basis": {
         "id": "t3",
         "kind": "telling"
        },
        "day": 28,
        "era": "xing",
        "kind": "date",
        "month": "jin",
        "period": "afternoon",
        "quote": "第三天下午",
        "year": 21
       },
       "quote": "第三天下午"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c16",
     "statement": "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":36,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"jin\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c16",
       "text": "星瑕在陈家面馆连摔三只碗",
       "statement": {
        "basis": {
         "id": "t5",
         "kind": "telling"
        },
        "day": 36,
        "era": "xing",
        "kind": "date",
        "month": "jin",
        "period": "noon",
        "quote": "第十一天中午",
        "year": 21
       },
       "quote": "第十一天中午"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c20",
     "statement": "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":7,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"dusk\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c20",
       "text": "星瑾生日，烤塌了一半的草莓蛋糕换来一声“哥”",
       "statement": {
        "basis": {
         "id": "t9",
         "kind": "telling"
        },
        "day": 7,
        "era": "xing",
        "kind": "date",
        "month": "sui",
        "period": "dusk",
        "year": 21
       },
       "quote": null
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c21",
     "statement": "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c21",
       "text": "二队查封彗的工作室，彗被带走",
       "statement": {
        "basis": {
         "id": "t10",
         "kind": "telling"
        },
        "day": 11,
        "era": "xing",
        "kind": "date",
        "month": "sui",
        "period": "night",
        "quote": "第二十二天的雨夜",
        "year": 21
       },
       "quote": "第二十二天的雨夜"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c24",
     "statement": "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":24,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第三十五天\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c24",
       "text": "林鸢搬进隔壁，送来一盒绿豆糕",
       "statement": {
        "basis": {
         "id": "t13",
         "kind": "telling"
        },
        "day": 24,
        "era": "xing",
        "kind": "date",
        "month": "sui",
        "quote": "第三十五天",
        "year": 21
       },
       "quote": "第三十五天"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c25",
     "statement": "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":32,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c25",
       "text": "葛川深夜上门，留下一张门禁卡",
       "statement": {
        "basis": {
         "id": "t14",
         "kind": "telling"
        },
        "day": 32,
        "era": "xing",
        "kind": "date",
        "month": "sui",
        "period": "deep",
        "quote": "第四十三天深夜",
        "year": 21
       },
       "quote": "第四十三天深夜"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c26",
     "statement": "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":29,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"quote\":\"第四十天\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c26",
       "text": "小满说哥哥陈屿两天没回家",
       "statement": {
        "basis": {
         "id": "t15",
         "kind": "telling"
        },
        "day": 29,
        "era": "xing",
        "kind": "date",
        "month": "sui",
        "quote": "第四十天",
        "year": 21
       },
       "quote": "第四十天"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c28",
     "statement": "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c28",
       "text": "林鸢深夜敲门：“我知道你是谁”",
       "statement": {
        "basis": {
         "id": "t17",
         "kind": "telling"
        },
        "day": 4,
        "era": "xing",
        "kind": "date",
        "month": "ku",
        "period": "deep",
        "quote": "第五十一天深夜",
        "year": 21
       },
       "quote": "第五十一天深夜"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c29",
     "statement": "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c29",
       "text": "文化祭清晨，咖啡馆开张，星瑾冲哥哥笑了一下",
       "statement": {
        "basis": {
         "id": "t18",
         "kind": "telling"
        },
        "day": 19,
        "era": "xing",
        "kind": "date",
        "month": "ku",
        "period": "dawn",
        "quote": "第六十六天清晨",
        "year": 21
       },
       "quote": "第六十六天清晨"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c30",
     "statement": "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c30",
       "text": "灾蚀警报响起，星瑾被穿志愿者马甲的人带走",
       "statement": {
        "basis": {
         "id": "t19",
         "kind": "telling"
        },
        "day": 19,
        "era": "xing",
        "kind": "date",
        "month": "ku",
        "period": "noon",
        "quote": "中午",
        "year": 21
       },
       "quote": "中午"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c31",
     "statement": "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":19,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c31",
       "text": "星瑕当着直播镜头变身，冲上钟楼",
       "statement": {
        "basis": {
         "id": "t20",
         "kind": "telling"
        },
        "day": 19,
        "era": "xing",
        "kind": "date",
        "month": "ku",
        "period": "afternoon",
        "quote": "下午",
        "year": 21
       },
       "quote": "下午"
      }
     ]
    },
    {
     "kind": "time-invalid",
     "change": "c33",
     "statement": "c33|{\"basis\":{\"kind\":\"author\"},\"day\":23,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"year\":21}",
     "reason": "era-missing",
     "details": [
      {
       "change": "c33",
       "text": "星瑾办休学，林鸢把兄妹接进安全屋",
       "statement": {
        "basis": {
         "kind": "author"
        },
        "day": 23,
        "era": "xing",
        "kind": "date",
        "month": "ku",
        "year": 21
       },
       "quote": null
      }
     ]
    }
   ]
  },
  "conflictFixVariant": {
   "change": "c27",
   "gap": {
    "min": 29,
    "max": 29,
    "unit": "day"
   },
   "consequences": null,
   "pendingAfter": [
    "time-invalid",
    "time-placement-mismatch"
   ],
   "starts": {
    "c21": {
     "state": "ok",
     "anchored": true,
     "lo": 322528080,
     "hi": 322528499,
     "earliest": {
      "refs": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":29,\"min\":29,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走二十九天\"}"
      ],
      "total": 3
     },
     "text": "星纪21年穗月",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      }
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      }
     },
     "dayNumbers": {
      "first": 22,
      "last": 23,
      "text": "第 22 天到第 23 天"
     }
    },
    "c22": {
     "state": "ok",
     "anchored": true,
     "lo": 322532400,
     "hi": 322532819,
     "earliest": {
      "refs": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c22|{\"basis\":{\"id\":\"t11\",\"kind\":\"telling\"},\"gap\":{\"max\":3,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"三天后\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":29,\"min\":29,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走二十九天\"}",
       "c22|{\"basis\":{\"id\":\"t11\",\"kind\":\"telling\"},\"gap\":{\"max\":3,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"三天后\"}"
      ],
      "total": 4
     },
     "text": "星纪21年穗月",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      }
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "sui",
       "name": "穗月"
      }
     },
     "dayNumbers": {
      "first": 25,
      "last": 26,
      "text": "第 25 天到第 26 天"
     }
    },
    "c27": {
     "state": "ok",
     "anchored": true,
     "lo": 322569840,
     "hi": 322570259,
     "earliest": {
      "refs": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":11,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"sui\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":29,\"min\":29,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走二十九天\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}"
      ],
      "total": 2
     },
     "text": "星纪21年枯月",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      }
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      }
     },
     "dayNumbers": {
      "first": 51,
      "last": 52,
      "text": "第 51 天到第 52 天"
     }
    },
    "c28": {
     "state": "ok",
     "anchored": true,
     "lo": 322570020,
     "hi": 322570259,
     "earliest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":4,\"era\":\"xing\",\"kind\":\"date\",\"month\":\"ku\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":21}"
      ],
      "total": 1
     },
     "text": "星纪21年枯月",
     "from": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      }
     },
     "to": {
      "year": 621,
      "era": {
       "id": "xing",
       "name": "星纪",
       "year": 21
      },
      "month": {
       "id": "ku",
       "name": "枯月"
      }
     },
     "dayNumbers": {
      "first": 51,
      "last": 52,
      "text": "第 51 天到第 52 天"
     }
    }
   }
  },
  "forkTimeMismatchVariant": {
   "back": {
    "min": 30,
    "max": 30,
    "unit": "day"
   },
   "items": [
    {
     "kind": "fork-time-mismatch",
     "line": "l1",
     "fork": "c37",
     "change": "c29",
     "reason": "cut-after-back"
    }
   ]
  }
 },
 "gregorian": {
  "name": "公历",
  "calendar": {
   "version": 1,
   "unit": "minute",
   "hoursPerDay": 24,
   "minutesPerHour": 60,
   "months": [
    {
     "id": "m1",
     "name": "1月",
     "days": 31
    },
    {
     "id": "m2",
     "name": "2月",
     "days": 28
    },
    {
     "id": "m3",
     "name": "3月",
     "days": 31
    },
    {
     "id": "m4",
     "name": "4月",
     "days": 30
    },
    {
     "id": "m5",
     "name": "5月",
     "days": 31
    },
    {
     "id": "m6",
     "name": "6月",
     "days": 30
    },
    {
     "id": "m7",
     "name": "7月",
     "days": 31
    },
    {
     "id": "m8",
     "name": "8月",
     "days": 31
    },
    {
     "id": "m9",
     "name": "9月",
     "days": 30
    },
    {
     "id": "m10",
     "name": "10月",
     "days": 31
    },
    {
     "id": "m11",
     "name": "11月",
     "days": 30
    },
    {
     "id": "m12",
     "name": "12月",
     "days": 31
    }
   ],
   "leap": [
    {
     "every": 4,
     "months": {
      "m2": 29
     }
    },
    {
     "every": 100,
     "months": {
      "m2": 28
     }
    },
    {
     "every": 400,
     "months": {
      "m2": 29
     }
    }
   ],
   "eras": [
    {
     "id": "ad",
     "name": "公元",
     "start": 1
    }
   ],
   "periods": [
    {
     "id": "dawn",
     "name": "清晨",
     "from": 5,
     "to": 8
    },
    {
     "id": "morning",
     "name": "上午",
     "from": 8,
     "to": 12
    },
    {
     "id": "noon",
     "name": "中午",
     "from": 12,
     "to": 14
    },
    {
     "id": "afternoon",
     "name": "下午",
     "from": 14,
     "to": 18
    },
    {
     "id": "dusk",
     "name": "傍晚",
     "from": 18,
     "to": 20
    },
    {
     "id": "night",
     "name": "夜里",
     "from": 20,
     "to": 5
    },
    {
     "id": "deep",
     "name": "深夜",
     "from": 23,
     "to": 3
    }
   ]
  },
  "calendarValid": true,
  "dayOne": {
   "year": 2025,
   "month": "m9",
   "day": 1
  },
  "fuzzy": {
   "words": {
    "几天": {
     "min": 2,
     "max": 9,
     "unit": "day"
    },
    "几个月": {
     "min": 2,
     "max": 11,
     "unit": "month"
    },
    "几年": {
     "min": 2,
     "max": 9,
     "unit": "year"
    },
    "不久": {
     "min": 0,
     "max": 7,
     "unit": "day"
    },
    "多年": {
     "min": 5,
     "unit": "year"
    }
   },
   "approx": {
    "year": 1,
    "month": 1,
    "day": 1,
    "hour": 1
   }
  },
  "people": [
   {
    "id": "e1",
    "key": "xia",
    "name": "星瑕",
    "summary": "哥哥。隐退的魔法少女，能倒回时间"
   },
   {
    "id": "e2",
    "key": "jin",
    "name": "星瑾",
    "summary": "妹妹，南城中学初三"
   },
   {
    "id": "e3",
    "key": "hui",
    "name": "彗",
    "summary": "魔偶师，造了星瑕逃出来用的魔偶"
   },
   {
    "id": "e4",
    "key": "lin",
    "name": "林鸢",
    "summary": "巡检组一队队长，搬进隔壁"
   },
   {
    "id": "e5",
    "key": "ge",
    "name": "葛川",
    "summary": "当年押送星瑕的人，现在是学校安保主任"
   }
  ],
  "chapters": [
   {
    "id": "1",
    "title": "好哥哥真难当",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "1",
     "range": {
      "lo": 1065398700,
      "hi": 1065398879
     },
     "anchored": 1,
     "unanchored": 1,
     "conflict": 0,
     "earliestBy": "c12",
     "latestBy": "c12",
     "earliest": {
      "refs": [
       "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年9月1日",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      },
      "day": 1
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      },
      "day": 1
     }
    }
   },
   {
    "id": "2",
    "title": "用钱说话",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "2",
     "range": {
      "lo": 1065402120,
      "hi": 1065402899
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c14",
     "latestBy": "c15",
     "earliest": {
      "refs": [
       "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
       "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
      ],
      "total": 2
     },
     "text": "公元2025年9月",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     }
    }
   },
   {
    "id": "5",
    "title": "面馆的第一天",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "5",
     "range": {
      "lo": 1065413520,
      "hi": 1065413639
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c16",
     "latestBy": "c16",
     "earliest": {
      "refs": [
       "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年9月11日",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      },
      "day": 11
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      },
      "day": 11
     }
    }
   },
   {
    "id": "6",
    "title": "巷尾的低语",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "6",
     "range": {
      "lo": 1065413520,
      "hi": 1065413639
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c17",
     "latestBy": "c17",
     "earliest": {
      "refs": [
       "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
       "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
       "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
      ],
      "total": 2
     },
     "text": "公元2025年9月11日",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      },
      "day": 11
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      },
      "day": 11
     }
    }
   },
   {
    "id": "7",
    "title": "草莓蛋糕",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "7",
     "range": {
      "lo": 1065423960,
      "hi": 1065424079
     },
     "anchored": 1,
     "unanchored": 2,
     "conflict": 0,
     "earliestBy": "c20",
     "latestBy": "c20",
     "earliest": {
      "refs": [
       "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年9月18日",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      },
      "day": 18
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      },
      "day": 18
     }
    }
   },
   {
    "id": "9",
    "title": "旧址雨夜",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "9",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 1
    }
   },
   {
    "id": "11",
    "title": "雨夜的伞",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "11",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 1
    }
   },
   {
    "id": "12",
    "title": "瑕的信号",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "12",
     "range": {
      "lo": 1065426840,
      "hi": 1065437039
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c23",
     "latestBy": "c23",
     "earliest": {
      "refs": [
       "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
       "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
       "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
      ],
      "total": 2
     },
     "text": "公元2025年9月",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     }
    }
   },
   {
    "id": "13",
    "title": "新邻居",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "13",
     "range": {
      "lo": 1065447360,
      "hi": 1065448799
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c24",
     "latestBy": "c24",
     "earliest": {
      "refs": [
       "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年10月5日",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      },
      "day": 5
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      },
      "day": 5
     }
    }
   },
   {
    "id": "16",
    "title": "门禁卡",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "16",
     "range": {
      "lo": 1065460260,
      "hi": 1065460499
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c25",
     "latestBy": "c25",
     "earliest": {
      "refs": [
       "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年10月",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      }
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      }
     }
    }
   },
   {
    "id": "17",
    "title": "灾蚀巢",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "17",
     "range": {
      "lo": 1065454560,
      "hi": 1065455999
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c26",
     "latestBy": "c26",
     "earliest": {
      "refs": [
       "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年10月10日",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      },
      "day": 10
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      },
      "day": 10
     }
    }
   },
   {
    "id": "19",
    "title": "老街封了",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "19",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 2
    }
   },
   {
    "id": "22",
    "title": "那条线上的南城",
    "line": "l2",
    "time": {
     "kind": "chapter",
     "chapter": "22",
     "range": {
      "lo": 1065402720,
      "hi": 1065412799
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c43",
     "latestBy": "c44",
     "earliest": {
      "refs": [
       "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
       "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
       "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
      ],
      "total": 3
     },
     "latest": {
      "refs": [
       "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"第十天\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年9月",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     }
    }
   },
   {
    "id": "24",
    "title": "文化祭",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "24",
     "range": {
      "lo": 1065492300,
      "hi": 1065492839
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c29",
     "latestBy": "c30",
     "earliest": {
      "refs": [
       "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年11月5日",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m11",
       "name": "11月"
      },
      "day": 5
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m11",
       "name": "11月"
      },
      "day": 5
     }
    }
   },
   {
    "id": "25",
    "title": "钟楼",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "25",
     "range": {
      "lo": 1065492840,
      "hi": 1065493119
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c31",
     "latestBy": "c32",
     "earliest": {
      "refs": [
       "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}",
       "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
      ],
      "total": 2
     },
     "text": "公元2025年11月5日",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m11",
       "name": "11月"
      },
      "day": 5
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m11",
       "name": "11月"
      },
      "day": 5
     }
    }
   },
   {
    "id": "26",
    "title": "第二次的清晨",
    "line": "l1",
    "time": {
     "kind": "chapter",
     "chapter": "26",
     "range": {
      "lo": 1065492300,
      "hi": 1065492839
     },
     "anchored": 2,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c38",
     "latestBy": "c39",
     "earliest": {
      "refs": [
       "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}",
       "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年11月5日",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m11",
       "name": "11月"
      },
      "day": 5
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m11",
       "name": "11月"
      },
      "day": 5
     }
    }
   },
   {
    "id": "27",
    "title": "安全屋",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "27",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 0
    }
   },
   {
    "id": "30",
    "title": "第九层",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "30",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 0
    }
   },
   {
    "id": "33",
    "title": "冬至夜的研究室",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "33",
     "range": {
      "lo": 1065545040,
      "hi": 1065545579
     },
     "anchored": 1,
     "unanchored": 0,
     "conflict": 0,
     "earliestBy": "c35",
     "latestBy": "c35",
     "earliest": {
      "refs": [
       "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}",
       "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}",
       "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
      ],
      "total": 2
     },
     "text": "公元2025年12月",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m12",
       "name": "12月"
      }
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m12",
       "name": "12月"
      }
     }
    }
   },
   {
    "id": "38",
    "title": "双王",
    "line": "main",
    "time": {
     "kind": "chapter",
     "chapter": "38",
     "range": null,
     "anchored": 0,
     "unanchored": 0,
     "conflict": 0
    }
   }
  ],
  "beats": [
   {
    "key": "hui-born",
    "id": "c1",
    "line": "main",
    "order": "a0",
    "text": "彗出生",
    "description": "按她自己说的年份。",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e3"
    ],
    "when": [
     {
      "kind": "birth",
      "who": "e3",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "date",
      "year": 1997,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "birth"
   },
   {
    "key": "hui-born-file",
    "id": "c2",
    "line": "main",
    "order": "a1",
    "text": "彗出生（总局档案上的年份）",
    "description": "档案比她自己说的晚两年。",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e3"
    ],
    "when": [
     {
      "kind": "birth",
      "who": "e3",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "date",
      "year": 1999,
      "quote": "档案登记的出生年份",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "birth-ambiguous：同一个人有两条出生"
   },
   {
    "key": "xia-born",
    "id": "c3",
    "line": "main",
    "order": "a2",
    "text": "星瑕出生",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "birth",
      "who": "e1",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "date",
      "year": 2005,
      "month": "m4",
      "day": 12,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "birth + 精确日期"
   },
   {
    "key": "jin-born",
    "id": "c4",
    "line": "main",
    "order": "a3",
    "text": "星瑾出生",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "birth",
      "who": "e2",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "date",
      "year": 2010,
      "month": "m9",
      "day": 18,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "birth + 精确日期"
   },
   {
    "key": "disaster",
    "id": "c5",
    "line": "main",
    "order": "a4",
    "text": "冬至夜，父母失控，南城半城塌陷",
    "description": "星瑕为护住妹妹觉醒，第一次倒回时间。",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1",
     "e2",
     "e3"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2022,
      "month": "m12",
      "day": 22,
      "period": "deep",
      "quote": "三年前冬至夜",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "age",
      "who": "e1",
      "years": {
       "min": 17,
       "max": 17
      },
      "quote": "十七岁那年",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [],
    "shows": "精确到时段 + 年龄"
   },
   {
    "key": "aunt",
    "id": "c6",
    "line": "main",
    "order": "a5",
    "text": "星瑾被送去姨妈家寄住",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c5",
      "gap": {
       "min": 3,
       "max": 10,
       "unit": "day"
      },
      "quote": "头七刚过",
      "basis": {
       "kind": "author"
      }
     },
     {
      "kind": "lasts",
      "lasts": {
       "min": 2,
       "max": 3,
       "unit": "year"
      },
      "quote": "一住就是快三年",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c5"
    ],
    "shows": "after + lasts（有长度的事）"
   },
   {
    "key": "front",
    "id": "c7",
    "line": "main",
    "order": "a6",
    "text": "星瑕在前线当王牌，星核上多了三道裂纹",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "quote",
      "quote": "打仗的那两年",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c5"
    ],
    "shows": "只有原话，读不出时间"
   },
   {
    "key": "jail",
    "id": "c8",
    "line": "main",
    "order": "a7",
    "text": "严鹤安了罪名，星瑕被软禁进静默所",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1",
     "e5"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2024,
      "month": "m9",
      "approx": true,
      "quote": "大概去年秋天",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c7"
    ],
    "shows": "approx：大约某月"
   },
   {
    "key": "record",
    "id": "c9",
    "line": "main",
    "order": "a8",
    "text": "彗在 03 号空壳里录下证词",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e3"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2024,
      "month": "m12",
      "day": 31,
      "quote": "旧历书上的最后一天",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c8"
    ],
    "shows": "time-invalid：改历法以后夜月没有 37 日"
   },
   {
    "key": "escape",
    "id": "c10",
    "line": "main",
    "order": "a9",
    "text": "雨夜，星瑕靠 01 号魔偶逃出静默所",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1",
     "e3"
    ],
    "when": [
     {
      "kind": "before",
      "of": "c12",
      "gap": {
       "min": 5,
       "max": 7,
       "unit": "month"
      },
      "quote": "半年前的雨夜",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c8"
    ],
    "shows": "before + 范围"
   },
   {
    "key": "home",
    "id": "c11",
    "line": "main",
    "order": "aA",
    "text": "星瑕以哥哥的样子回来，把星瑾接回家",
    "certainty": "decided",
    "written": true,
    "chapter": null,
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "before",
      "of": "c12",
      "gap": {
       "min": 7,
       "max": 7,
       "unit": "day"
      },
      "quote": "开学前一周",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c10",
     "c6"
    ],
    "shows": "before + 确切间隔"
   },
   {
    "key": "egg",
    "id": "c12",
    "line": "main",
    "order": "aB",
    "text": "早餐，星瑾不吃煎蛋，出门上学",
    "certainty": "decided",
    "written": true,
    "chapter": "1",
    "quote": "“我说过不吃煎蛋。”星瑾把盘子推开，拎起书包走了。",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m9",
      "day": 1,
      "period": "dawn",
      "basis": {
       "kind": "telling",
       "id": "t1"
      }
     }
    ],
    "causedBy": [
     "c11"
    ],
    "shows": "第 1 天"
   },
   {
    "key": "mirror",
    "id": "c13",
    "line": "main",
    "order": "aC",
    "text": "镜子里的少年散开，露出银白长发",
    "certainty": "decided",
    "written": true,
    "chapter": "1",
    "quote": "镜子里那个瘦高的少年像水面一样晃了晃，散开了。",
    "cast": [
     "e1"
    ],
    "when": [],
    "causedBy": [],
    "shows": "没有时间说法"
   },
   {
    "key": "card",
    "id": "c14",
    "line": "main",
    "order": "aD",
    "text": "星瑕办了张卡，存进两万给妹妹",
    "certainty": "decided",
    "written": true,
    "chapter": "2",
    "quote": "他把两万块存进新办的卡里，觉得这就是第一条守则。",
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m9",
      "day": 3,
      "period": "afternoon",
      "quote": "第三天下午",
      "basis": {
       "kind": "telling",
       "id": "t3"
      }
     }
    ],
    "causedBy": [
     "c12"
    ],
    "shows": "第 3 天下午"
   },
   {
    "key": "refuse",
    "id": "c15",
    "line": "main",
    "order": "aE",
    "text": "星瑾没碰那张卡：“三年，一个电话都没有”",
    "certainty": "decided",
    "written": true,
    "chapter": "2",
    "quote": "当天夜里，星瑾没有碰那张卡。“三年，一个电话都没有。”",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c14",
      "gap": {
       "min": 4,
       "max": 9,
       "unit": "hour"
      },
      "quote": "当天夜里",
      "basis": {
       "kind": "telling",
       "id": "t4"
      }
     }
    ],
    "causedBy": [
     "c14"
    ],
    "shows": "after + 小时"
   },
   {
    "key": "plates",
    "id": "c16",
    "line": "main",
    "order": "aF",
    "text": "星瑕在陈家面馆连摔三只碗",
    "certainty": "decided",
    "written": true,
    "chapter": "5",
    "quote": "第十一天中午，他摔了第三只碗。陈叔叹了口气。",
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m9",
      "day": 11,
      "period": "noon",
      "quote": "第十一天中午",
      "basis": {
       "kind": "telling",
       "id": "t5"
      }
     }
    ],
    "causedBy": [
     "c15"
    ]
   },
   {
    "key": "report",
    "id": "c17",
    "line": "main",
    "order": "aG",
    "text": "同一时刻，葛川把星瑕的行踪报给严鹤",
    "certainty": "decided",
    "written": true,
    "chapter": "6",
    "quote": "就在碗碎的那个中午，葛川拨通了副部长的电话。",
    "cast": [
     "e5"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c16",
      "gap": {
       "min": 0,
       "max": 0,
       "unit": "minute"
      },
      "quote": "就在碗碎的那个中午",
      "basis": {
       "kind": "telling",
       "id": "t6"
      }
     }
    ],
    "causedBy": [],
    "shows": "跨章的同时组"
   },
   {
    "key": "teach",
    "id": "c18",
    "line": "main",
    "order": "aH",
    "text": "彗教星瑕给魔偶换灯芯",
    "certainty": "decided",
    "written": true,
    "chapter": "7",
    "quote": "彗把镊子塞给他：“先学会换灯芯。”",
    "cast": [
     "e1",
     "e3"
    ],
    "when": [],
    "causedBy": [],
    "shows": "无锚分量的起点"
   },
   {
    "key": "lamp",
    "id": "c19",
    "line": "main",
    "order": "aI",
    "text": "星瑕自己换好了第一根灯芯",
    "certainty": "decided",
    "written": true,
    "chapter": "7",
    "quote": "一星期以后，他自己换好了第一根。",
    "cast": [
     "e1"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c18",
      "gap": {
       "min": 7,
       "max": 7,
       "unit": "day"
      },
      "quote": "一星期以后",
      "basis": {
       "kind": "telling",
       "id": "t8"
      }
     }
    ],
    "causedBy": [
     "c18"
    ],
    "shows": "无锚的相对分量：只知道隔七天，不知道是哪天"
   },
   {
    "key": "cake",
    "id": "c20",
    "line": "main",
    "order": "aJ",
    "text": "星瑾生日，烤塌了一半的草莓蛋糕换来一声“哥”",
    "certainty": "decided",
    "written": true,
    "chapter": "7",
    "quote": "蛋糕塌了一半。她切下一角，很小声地叫了一声“哥”。",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m9",
      "day": 18,
      "period": "dusk",
      "basis": {
       "kind": "telling",
       "id": "t9"
      }
     },
     {
      "kind": "age",
      "who": "e2",
      "years": {
       "min": 15,
       "max": 15
      },
      "quote": "十五岁生日",
      "basis": {
       "kind": "telling",
       "id": "t9"
      }
     }
    ],
    "causedBy": [
     "c15"
    ],
    "shows": "日期 + 年龄，正好在生日那天"
   },
   {
    "key": "search",
    "id": "c21",
    "line": "main",
    "order": "aK",
    "text": "二队查封彗的工作室，彗被带走",
    "certainty": "decided",
    "written": true,
    "chapter": "9",
    "quote": "第二十二天的雨夜，封条贴上了地下车库。彗被带走了。",
    "cast": [
     "e3"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m9",
      "day": 22,
      "period": "night",
      "quote": "第二十二天的雨夜",
      "basis": {
       "kind": "telling",
       "id": "t10"
      }
     }
    ],
    "causedBy": [
     "c17"
    ],
    "shows": "打架的环上的一件"
   },
   {
    "key": "rain",
    "id": "c22",
    "line": "main",
    "order": "aL",
    "text": "灾蚀涌上街头，星瑕当街变身，被星瑾看见",
    "certainty": "decided",
    "written": true,
    "chapter": "11",
    "quote": "三天后又是雨夜。伞掉在地上，她看着银发的哥哥。",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c21",
      "gap": {
       "min": 3,
       "max": 3,
       "unit": "day"
      },
      "quote": "三天后",
      "basis": {
       "kind": "telling",
       "id": "t11"
      }
     }
    ],
    "causedBy": [
     "c21"
    ],
    "shows": "after + 三天（跟着打架的环一起变成不可确定）"
   },
   {
    "key": "signal",
    "id": "c23",
    "line": "main",
    "order": "aM",
    "text": "林鸢从银行监控里认出“瑕”还活着",
    "certainty": "decided",
    "written": true,
    "chapter": "12",
    "quote": "几天以后，林鸢把监控停在一缕银发上。",
    "cast": [
     "e4"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c20",
      "gap": {
       "word": "几天"
      },
      "quote": "几天以后",
      "basis": {
       "kind": "telling",
       "id": "t12"
      }
     }
    ],
    "causedBy": [
     "c14"
    ],
    "shows": "模糊词：几天"
   },
   {
    "key": "move",
    "id": "c24",
    "line": "main",
    "order": "aN",
    "text": "林鸢搬进隔壁，送来一盒绿豆糕",
    "certainty": "decided",
    "written": true,
    "chapter": "13",
    "quote": "第三十五天，隔壁搬来一个二十六岁的保险调查员。证件上写的是二十八。",
    "cast": [
     "e4",
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m10",
      "day": 5,
      "quote": "第三十五天",
      "basis": {
       "kind": "telling",
       "id": "t13"
      }
     },
     {
      "kind": "age",
      "who": "e4",
      "years": {
       "min": 26,
       "max": 26
      },
      "quote": "二十六岁",
      "basis": {
       "kind": "telling",
       "id": "t13"
      }
     },
     {
      "kind": "age",
      "who": "e4",
      "years": {
       "min": 28,
       "max": 28
      },
      "quote": "证件上写的是二十八",
      "basis": {
       "kind": "telling",
       "id": "t13"
      }
     }
    ],
    "causedBy": [
     "c23"
    ],
    "shows": "time-age-disagree：两条年龄没有共同的岁数"
   },
   {
    "key": "visit",
    "id": "c25",
    "line": "main",
    "order": "aO",
    "text": "葛川深夜上门，留下一张门禁卡",
    "certainty": "decided",
    "written": true,
    "chapter": "16",
    "quote": "第四十三天深夜，有人敲门。“当年是我把你送进去的。”",
    "cast": [
     "e5",
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m10",
      "day": 13,
      "period": "deep",
      "quote": "第四十三天深夜",
      "basis": {
       "kind": "telling",
       "id": "t14"
      }
     }
    ],
    "causedBy": [
     "c17"
    ]
   },
   {
    "key": "missing",
    "id": "c26",
    "line": "main",
    "order": "aP",
    "text": "小满说哥哥陈屿两天没回家",
    "certainty": "decided",
    "written": true,
    "chapter": "17",
    "quote": "“是第四十天的事，”小满说，“我哥两天没回家了。”",
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m10",
      "day": 10,
      "quote": "第四十天",
      "basis": {
       "kind": "telling",
       "id": "t15"
      }
     }
    ],
    "causedBy": [],
    "shows": "time-placement-mismatch：先后排在葛川上门之后，时间却更早"
   },
   {
    "key": "code",
    "id": "c27",
    "line": "main",
    "order": "aQ",
    "text": "门缝下塞进彗的暗号：“我在静默所”",
    "certainty": "decided",
    "written": true,
    "chapter": "19",
    "quote": "彗被带走整整五十天，门缝下塞进一张纸条。当天夜里，林鸢敲了门。",
    "cast": [
     "e1",
     "e3"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c21",
      "gap": {
       "min": 50,
       "max": 50,
       "unit": "day"
      },
      "quote": "彗被带走整整五十天",
      "basis": {
       "kind": "telling",
       "id": "t16"
      }
     },
     {
      "kind": "before",
      "of": "c28",
      "gap": {
       "min": 0,
       "max": 12,
       "unit": "hour"
      },
      "quote": "当天夜里，林鸢敲了门",
      "basis": {
       "kind": "telling",
       "id": "t16"
      }
     }
    ],
    "causedBy": [
     "c21"
    ],
    "shows": "time-conflict 的环：五十天对不上第 22 天到第 51 天"
   },
   {
    "key": "knock",
    "id": "c28",
    "line": "main",
    "order": "aR",
    "text": "林鸢深夜敲门：“我知道你是谁”",
    "certainty": "decided",
    "written": true,
    "chapter": "19",
    "quote": "第五十一天深夜，林鸢看着星瑾说：“我知道你是谁。”",
    "cast": [
     "e4",
     "e2",
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m10",
      "day": 21,
      "period": "deep",
      "quote": "第五十一天深夜",
      "basis": {
       "kind": "telling",
       "id": "t17"
      }
     }
    ],
    "causedBy": [
     "c23",
     "c24"
    ],
    "shows": "打架的环上的一件"
   },
   {
    "key": "open",
    "id": "c29",
    "line": "main",
    "order": "aS",
    "text": "文化祭清晨，咖啡馆开张，星瑾冲哥哥笑了一下",
    "certainty": "decided",
    "written": true,
    "chapter": "24",
    "quote": "第六十六天清晨，她穿着女仆装收银，冲他笑了一下。",
    "cast": [
     "e2",
     "e1"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m11",
      "day": 5,
      "period": "dawn",
      "quote": "第六十六天清晨",
      "basis": {
       "kind": "telling",
       "id": "t18"
      }
     }
    ],
    "causedBy": [],
    "shows": "回溯的切口"
   },
   {
    "key": "alarm",
    "id": "c30",
    "line": "main",
    "order": "aT",
    "text": "灾蚀警报响起，星瑾被穿志愿者马甲的人带走",
    "certainty": "decided",
    "written": true,
    "chapter": "24",
    "quote": "中午，广播里响起警报。人群里有一件志愿者马甲。",
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m11",
      "day": 5,
      "period": "noon",
      "quote": "中午",
      "basis": {
       "kind": "telling",
       "id": "t19"
      }
     }
    ],
    "causedBy": [
     "c29"
    ],
    "shows": "被抹掉的那段"
   },
   {
    "key": "transform",
    "id": "c31",
    "line": "main",
    "order": "aU",
    "text": "星瑕当着直播镜头变身，冲上钟楼",
    "certainty": "decided",
    "written": true,
    "chapter": "25",
    "quote": "下午，全校的镜头都对着钟楼。他不再藏了。",
    "cast": [
     "e1",
     "e5",
     "e4"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m11",
      "day": 5,
      "period": "afternoon",
      "quote": "下午",
      "basis": {
       "kind": "telling",
       "id": "t20"
      }
     }
    ],
    "causedBy": [
     "c30"
    ],
    "shows": "被抹掉的那段"
   },
   {
    "key": "fall",
    "id": "c32",
    "line": "main",
    "order": "aV",
    "text": "星瑾从钟楼坠落，星瑕没抓住",
    "certainty": "decided",
    "written": true,
    "chapter": "25",
    "quote": "他没抓住。抱着妹妹，他把时间倒了回去。",
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c31",
      "gap": {
       "min": 10,
       "max": 40,
       "unit": "minute"
      },
      "basis": {
       "kind": "inferred",
       "note": "一路打上钟楼的长度"
      }
     }
    ],
    "causedBy": [
     "c31"
    ],
    "shows": "回溯的触发处；推断的依据"
   },
   {
    "key": "leave",
    "id": "c33",
    "line": "main",
    "order": "aW",
    "text": "星瑾办休学，林鸢把兄妹接进安全屋",
    "certainty": "decided",
    "written": false,
    "chapter": null,
    "cast": [
     "e2",
     "e1",
     "e4"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m11",
      "day": 9,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c32"
    ],
    "shows": "还没讲的拍（建分叉时可复制）"
   },
   {
    "key": "ninth",
    "id": "c34",
    "line": "main",
    "order": "aX",
    "text": "潜入静默所第九层，彗隔着玻璃说“你只剩两道了”",
    "certainty": "decided",
    "written": false,
    "chapter": null,
    "cast": [
     "e1",
     "e3",
     "e4"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c33",
      "gap": {
       "min": 10,
       "max": 10,
       "unit": "day"
      },
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c27",
     "c25"
    ],
    "shows": "还没讲的拍，时间引用另一条未讲拍"
   },
   {
    "key": "hearing",
    "id": "c35",
    "line": "main",
    "order": "aY",
    "text": "听证会上严鹤被当场收押",
    "certainty": "decided",
    "written": false,
    "chapter": "33",
    "cast": [
     "e4",
     "e1"
    ],
    "when": [
     {
      "kind": "before",
      "of": "c36",
      "gap": {
       "min": 10,
       "max": 10,
       "unit": "day"
      },
      "quote": "冬至前十天",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c34"
    ],
    "shows": "细纲已排进第 33 章的计划拍：建分叉的未讲拍预览不列它"
   },
   {
    "key": "solstice",
    "id": "c36",
    "line": "main",
    "order": "aZ",
    "text": "冬至夜，双王醒来",
    "certainty": "decided",
    "written": false,
    "chapter": null,
    "cast": [
     "e1",
     "e2"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m12",
      "day": 21,
      "period": "night",
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": [
     "c35"
    ]
   },
   {
    "key": "again",
    "id": "c38",
    "line": "l1",
    "order": "aSV",
    "text": "星瑕敲开隔壁的门，当着林鸢的面变身",
    "certainty": "decided",
    "written": true,
    "chapter": "26",
    "quote": "天刚亮，他敲开隔壁的门，把七点零二分的短信念给她听。",
    "cast": [
     "e1",
     "e4"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c29",
      "gap": {
       "min": 0,
       "max": 1,
       "unit": "hour"
      },
      "quote": "天刚亮",
      "basis": {
       "kind": "telling",
       "id": "t23"
      }
     }
    ],
    "causedBy": [],
    "shows": "子线的第一拍"
   },
   {
    "key": "nofall",
    "id": "c39",
    "line": "l1",
    "order": "aSl",
    "text": "警报照旧响起，这一次没有人坠落",
    "certainty": "decided",
    "written": true,
    "chapter": "26",
    "quote": "中午，警报照旧响起。钟楼上只有一个纸人。",
    "cast": [
     "e1",
     "e2",
     "e4",
     "e5"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m11",
      "day": 5,
      "period": "noon",
      "quote": "中午",
      "basis": {
       "kind": "telling",
       "id": "t24"
      }
     }
    ],
    "causedBy": [
     "c38"
    ]
   },
   {
    "key": "leave-copy",
    "id": "c40",
    "line": "l1",
    "order": null,
    "text": "星瑾办休学，林鸢把兄妹接进安全屋",
    "certainty": "idea",
    "written": false,
    "chapter": null,
    "cast": [
     "e2",
     "e1",
     "e4"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m11",
      "day": 9,
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": []
   },
   {
    "key": "ninth-copy",
    "id": "c41",
    "line": "l1",
    "order": null,
    "text": "潜入静默所第九层，彗隔着玻璃说“你只剩两道了”",
    "certainty": "idea",
    "written": false,
    "chapter": null,
    "cast": [
     "e1",
     "e3",
     "e4"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c40",
      "gap": {
       "min": 10,
       "max": 10,
       "unit": "day"
      },
      "basis": {
       "kind": "author"
      }
     }
    ],
    "causedBy": []
   },
   {
    "key": "cold",
    "id": "c43",
    "line": "l2",
    "order": "aEG",
    "text": "星瑾一夜没睡，清晨搬回姨妈家",
    "certainty": "decided",
    "written": true,
    "chapter": "22",
    "quote": "第二天清晨，她收拾好行李，回了姨妈家。",
    "cast": [
     "e2"
    ],
    "when": [
     {
      "kind": "after",
      "of": "c15",
      "gap": {
       "min": 6,
       "max": 12,
       "unit": "hour"
      },
      "quote": "第二天清晨",
      "basis": {
       "kind": "telling",
       "id": "t25"
      }
     }
    ],
    "causedBy": [
     "c15"
    ]
   },
   {
    "key": "van",
    "id": "c44",
    "line": "l2",
    "order": "aEO",
    "text": "葛川以“保护”为名把星瑾带上白车",
    "certainty": "decided",
    "written": true,
    "chapter": "22",
    "quote": "第十天，她上了那辆白车，再也没回学校。",
    "cast": [
     "e2",
     "e5"
    ],
    "when": [
     {
      "kind": "date",
      "year": 2025,
      "month": "m9",
      "day": 10,
      "quote": "第十天",
      "basis": {
       "kind": "telling",
       "id": "t26"
      }
     }
    ],
    "causedBy": [
     "c43"
    ],
    "shows": "这条线到此为止（end: stop）"
   }
  ],
  "views": {
   "main": [
    "c1",
    "c2",
    "c3",
    "c4",
    "c5",
    "c6",
    "c7",
    "c8",
    "c9",
    "c10",
    "c11",
    "c12",
    "c13",
    "c14",
    "c15",
    "c42",
    "c16",
    "c17",
    "c18",
    "c19",
    "c20",
    "c21",
    "c22",
    "c23",
    "c24",
    "c25",
    "c26",
    "c27",
    "c28",
    "c29",
    "c30",
    "c31",
    "c32",
    "c37",
    "c33",
    "c34",
    "c35",
    "c36"
   ],
   "l1": [
    "c1",
    "c2",
    "c3",
    "c4",
    "c5",
    "c6",
    "c7",
    "c8",
    "c9",
    "c10",
    "c11",
    "c12",
    "c13",
    "c14",
    "c15",
    "c42",
    "c16",
    "c17",
    "c18",
    "c19",
    "c20",
    "c21",
    "c22",
    "c23",
    "c24",
    "c25",
    "c26",
    "c27",
    "c28",
    "c29",
    "c38",
    "c39",
    "c40",
    "c41"
   ],
   "l2": [
    "c1",
    "c2",
    "c3",
    "c4",
    "c5",
    "c6",
    "c7",
    "c8",
    "c9",
    "c10",
    "c11",
    "c12",
    "c13",
    "c14",
    "c15",
    "c43",
    "c44"
   ]
  },
  "ranges": {
   "main": {
    "c1": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1050321600,
      "hi": 1050847199,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "text": "公元1997年",
      "from": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      },
      "to": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1050321600,
      "hi": 1050847199,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "text": "公元1997年",
      "from": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      },
      "to": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      }
     }
    },
    "c2": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1051372800,
      "hi": 1051898399,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "text": "公元1999年",
      "from": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      },
      "to": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1051372800,
      "hi": 1051898399,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "text": "公元1999年",
      "from": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      },
      "to": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      }
     }
    },
    "c3": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1054674720,
      "hi": 1054676159,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "text": "公元2005年4月12日",
      "from": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      },
      "to": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1054674720,
      "hi": 1054676159,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "text": "公元2005年4月12日",
      "from": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      },
      "to": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      }
     }
    },
    "c4": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1057533120,
      "hi": 1057534559,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "text": "公元2010年9月18日",
      "from": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1057533120,
      "hi": 1057534559,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "text": "公元2010年9月18日",
      "from": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      }
     }
    },
    "c5": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1063982820,
      "hi": 1063983059,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "text": "公元2022年12月",
      "from": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1063982820,
      "hi": 1063983059,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "text": "公元2022年12月",
      "from": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      }
     }
    },
    "c6": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1063987140,
      "hi": 1063997459,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "text": "公元2022年12月25日至公元2023年1月2日",
      "from": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 25
      },
      "to": {
       "year": 2023,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2023
       },
       "month": {
        "id": "m1",
        "name": "1月"
       },
       "day": 2
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065038340,
      "hi": 1065575699,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "text": "公元2024年12月24日至公元2026年1月2日",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 24
      },
      "to": {
       "year": 2026,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2026
       },
       "month": {
        "id": "m1",
        "name": "1月"
       },
       "day": 2
      }
     }
    },
    "c7": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c8": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1064828160,
      "hi": 1064960639,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1064828160,
      "hi": 1064960639,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      }
     }
    },
    "c9": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065047040,
      "hi": 1065048479,
      "earliest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年12月31日",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065047040,
      "hi": 1065048479,
      "earliest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年12月31日",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      }
     }
    },
    "c10": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065089100,
      "hi": 1065182879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "公元2025年",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065089100,
      "hi": 1065182879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "公元2025年",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      }
     }
    },
    "c11": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065388620,
      "hi": 1065388799,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "公元2025年8月25日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065388620,
      "hi": 1065388799,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "公元2025年8月25日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      }
     }
    },
    "c12": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065398700,
      "hi": 1065398879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月1日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065398700,
      "hi": 1065398879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月1日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     }
    },
    "c13": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c14": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402120,
      "hi": 1065402359,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月3日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402120,
      "hi": 1065402359,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月3日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     }
    },
    "c15": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402360,
      "hi": 1065402899,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402360,
      "hi": 1065402899,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     }
    },
    "c16": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065413520,
      "hi": 1065413639,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月11日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065413520,
      "hi": 1065413639,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月11日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     }
    },
    "c17": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065413520,
      "hi": 1065413639,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月11日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065413520,
      "hi": 1065413639,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月11日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     }
    },
    "c18": {
     "start": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 0,
      "hi": 0,
      "earliest": {
       "refs": [],
       "total": 0
      },
      "latest": {
       "refs": [],
       "total": 0
      },
      "text": "相对 c18：0 到 0"
     },
     "end": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 0,
      "hi": 0,
      "earliest": {
       "refs": [],
       "total": 0
      },
      "latest": {
       "refs": [],
       "total": 0
      },
      "text": "相对 c18：0 到 0"
     }
    },
    "c19": {
     "start": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 10080,
      "hi": 10080,
      "earliest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "text": "相对 c18：7天 到 7天"
     },
     "end": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 10080,
      "hi": 10080,
      "earliest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "text": "相对 c18：7天 到 7天"
     }
    },
    "c20": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065423960,
      "hi": 1065424079,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月18日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "dayNumbers": {
       "first": 18,
       "last": 18,
       "text": "第 18 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065423960,
      "hi": 1065424079,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月18日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "dayNumbers": {
       "first": 18,
       "last": 18,
       "text": "第 18 天"
      }
     }
    },
    "c21": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     }
    },
    "c22": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     }
    },
    "c23": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065426840,
      "hi": 1065437039,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 20,
       "last": 27,
       "text": "第 20 天到第 27 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065426840,
      "hi": 1065437039,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 20,
       "last": 27,
       "text": "第 20 天到第 27 天"
      }
     }
    },
    "c24": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065447360,
      "hi": 1065448799,
      "earliest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 35,
       "last": 35,
       "text": "第 35 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065447360,
      "hi": 1065448799,
      "earliest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 35,
       "last": 35,
       "text": "第 35 天"
      }
     }
    },
    "c25": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065460260,
      "hi": 1065460499,
      "earliest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      },
      "dayNumbers": {
       "first": 43,
       "last": 44,
       "text": "第 43 天到第 44 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065460260,
      "hi": 1065460499,
      "earliest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      },
      "dayNumbers": {
       "first": 43,
       "last": 44,
       "text": "第 43 天到第 44 天"
      }
     }
    },
    "c26": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065454560,
      "hi": 1065455999,
      "earliest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月10日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      },
      "dayNumbers": {
       "first": 40,
       "last": 40,
       "text": "第 40 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065454560,
      "hi": 1065455999,
      "earliest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月10日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      },
      "dayNumbers": {
       "first": 40,
       "last": 40,
       "text": "第 40 天"
      }
     }
    },
    "c27": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     }
    },
    "c28": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     }
    },
    "c29": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492300,
      "hi": 1065492479,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492300,
      "hi": 1065492479,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c30": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492720,
      "hi": 1065492839,
      "earliest": {
       "refs": [
        "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492720,
      "hi": 1065492839,
      "earliest": {
       "refs": [
        "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c30|{\"basis\":{\"id\":\"t19\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c31": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492840,
      "hi": 1065493079,
      "earliest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492840,
      "hi": 1065493079,
      "earliest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c32": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492850,
      "hi": 1065493119,
      "earliest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}",
        "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}",
        "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
       ],
       "total": 2
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492850,
      "hi": 1065493119,
      "earliest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}",
        "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c31|{\"basis\":{\"id\":\"t20\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"afternoon\",\"quote\":\"下午\",\"year\":2025}",
        "c32|{\"basis\":{\"kind\":\"inferred\",\"note\":\"一路打上钟楼的长度\"},\"gap\":{\"max\":40,\"min\":10,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c31\"}"
       ],
       "total": 2
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c33": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065497760,
      "hi": 1065499199,
      "earliest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":9,\"kind\":\"date\",\"month\":\"m11\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":9,\"kind\":\"date\",\"month\":\"m11\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月9日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 9
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 9
      },
      "dayNumbers": {
       "first": 70,
       "last": 70,
       "text": "第 70 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065497760,
      "hi": 1065499199,
      "earliest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":9,\"kind\":\"date\",\"month\":\"m11\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":9,\"kind\":\"date\",\"month\":\"m11\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月9日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 9
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 9
      },
      "dayNumbers": {
       "first": 70,
       "last": 70,
       "text": "第 70 天"
      }
     }
    },
    "c34": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065512160,
      "hi": 1065513599,
      "earliest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":9,\"kind\":\"date\",\"month\":\"m11\",\"year\":2025}",
        "c34|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c33\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":9,\"kind\":\"date\",\"month\":\"m11\",\"year\":2025}",
        "c34|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c33\"}"
       ],
       "total": 2
      },
      "text": "公元2025年11月19日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 19
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 80,
       "last": 80,
       "text": "第 80 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065512160,
      "hi": 1065513599,
      "earliest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":9,\"kind\":\"date\",\"month\":\"m11\",\"year\":2025}",
        "c34|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c33\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c33|{\"basis\":{\"kind\":\"author\"},\"day\":9,\"kind\":\"date\",\"month\":\"m11\",\"year\":2025}",
        "c34|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c33\"}"
       ],
       "total": 2
      },
      "text": "公元2025年11月19日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 19
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 19
      },
      "dayNumbers": {
       "first": 80,
       "last": 80,
       "text": "第 80 天"
      }
     }
    },
    "c35": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065545040,
      "hi": 1065545579,
      "earliest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}",
        "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}",
        "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
       ],
       "total": 2
      },
      "text": "公元2025年12月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "dayNumbers": {
       "first": 102,
       "last": 103,
       "text": "第 102 天到第 103 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065545040,
      "hi": 1065545579,
      "earliest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}",
        "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}",
        "c35|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":10,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c36\",\"quote\":\"冬至前十天\"}"
       ],
       "total": 2
      },
      "text": "公元2025年12月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "dayNumbers": {
       "first": 102,
       "last": 103,
       "text": "第 102 天到第 103 天"
      }
     }
    },
    "c36": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065559440,
      "hi": 1065559979,
      "earliest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年12月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "dayNumbers": {
       "first": 112,
       "last": 113,
       "text": "第 112 天到第 113 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065559440,
      "hi": 1065559979,
      "earliest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c36|{\"basis\":{\"kind\":\"author\"},\"day\":21,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"night\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年12月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "dayNumbers": {
       "first": 112,
       "last": 113,
       "text": "第 112 天到第 113 天"
      }
     }
    }
   },
   "l1": {
    "c1": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1050321600,
      "hi": 1050847199,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "text": "公元1997年",
      "from": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      },
      "to": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1050321600,
      "hi": 1050847199,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "text": "公元1997年",
      "from": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      },
      "to": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      }
     }
    },
    "c2": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1051372800,
      "hi": 1051898399,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "text": "公元1999年",
      "from": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      },
      "to": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1051372800,
      "hi": 1051898399,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "text": "公元1999年",
      "from": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      },
      "to": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      }
     }
    },
    "c3": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1054674720,
      "hi": 1054676159,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "text": "公元2005年4月12日",
      "from": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      },
      "to": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1054674720,
      "hi": 1054676159,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "text": "公元2005年4月12日",
      "from": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      },
      "to": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      }
     }
    },
    "c4": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1057533120,
      "hi": 1057534559,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "text": "公元2010年9月18日",
      "from": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1057533120,
      "hi": 1057534559,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "text": "公元2010年9月18日",
      "from": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      }
     }
    },
    "c5": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1063982820,
      "hi": 1063983059,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "text": "公元2022年12月",
      "from": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1063982820,
      "hi": 1063983059,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "text": "公元2022年12月",
      "from": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      }
     }
    },
    "c6": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1063987140,
      "hi": 1063997459,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "text": "公元2022年12月25日至公元2023年1月2日",
      "from": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 25
      },
      "to": {
       "year": 2023,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2023
       },
       "month": {
        "id": "m1",
        "name": "1月"
       },
       "day": 2
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065038340,
      "hi": 1065575699,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "text": "公元2024年12月24日至公元2026年1月2日",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 24
      },
      "to": {
       "year": 2026,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2026
       },
       "month": {
        "id": "m1",
        "name": "1月"
       },
       "day": 2
      }
     }
    },
    "c7": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c8": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1064828160,
      "hi": 1064960639,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1064828160,
      "hi": 1064960639,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      }
     }
    },
    "c9": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065047040,
      "hi": 1065048479,
      "earliest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年12月31日",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065047040,
      "hi": 1065048479,
      "earliest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年12月31日",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      }
     }
    },
    "c10": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065089100,
      "hi": 1065182879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "公元2025年",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065089100,
      "hi": 1065182879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "公元2025年",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      }
     }
    },
    "c11": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065388620,
      "hi": 1065388799,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "公元2025年8月25日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065388620,
      "hi": 1065388799,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "公元2025年8月25日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      }
     }
    },
    "c12": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065398700,
      "hi": 1065398879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月1日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065398700,
      "hi": 1065398879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月1日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     }
    },
    "c13": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c14": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402120,
      "hi": 1065402359,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月3日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402120,
      "hi": 1065402359,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月3日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     }
    },
    "c15": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402360,
      "hi": 1065402899,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402360,
      "hi": 1065402899,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     }
    },
    "c16": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065413520,
      "hi": 1065413639,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月11日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065413520,
      "hi": 1065413639,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月11日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     }
    },
    "c17": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065413520,
      "hi": 1065413639,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月11日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065413520,
      "hi": 1065413639,
      "earliest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c16|{\"basis\":{\"id\":\"t5\",\"kind\":\"telling\"},\"day\":11,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"noon\",\"quote\":\"第十一天中午\",\"year\":2025}",
        "c17|{\"basis\":{\"id\":\"t6\",\"kind\":\"telling\"},\"gap\":{\"max\":0,\"min\":0,\"unit\":\"minute\"},\"kind\":\"after\",\"of\":\"c16\",\"quote\":\"就在碗碎的那个中午\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月11日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 11
      },
      "dayNumbers": {
       "first": 11,
       "last": 11,
       "text": "第 11 天"
      }
     }
    },
    "c18": {
     "start": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 0,
      "hi": 0,
      "earliest": {
       "refs": [],
       "total": 0
      },
      "latest": {
       "refs": [],
       "total": 0
      },
      "text": "相对 c18：0 到 0"
     },
     "end": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 0,
      "hi": 0,
      "earliest": {
       "refs": [],
       "total": 0
      },
      "latest": {
       "refs": [],
       "total": 0
      },
      "text": "相对 c18：0 到 0"
     }
    },
    "c19": {
     "start": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 10080,
      "hi": 10080,
      "earliest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "text": "相对 c18：7天 到 7天"
     },
     "end": {
      "state": "ok",
      "anchored": false,
      "relativeTo": "c18",
      "lo": 10080,
      "hi": 10080,
      "earliest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c19|{\"basis\":{\"id\":\"t8\",\"kind\":\"telling\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c18\",\"quote\":\"一星期以后\"}"
       ],
       "total": 1
      },
      "text": "相对 c18：7天 到 7天"
     }
    },
    "c20": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065423960,
      "hi": 1065424079,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月18日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "dayNumbers": {
       "first": 18,
       "last": 18,
       "text": "第 18 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065423960,
      "hi": 1065424079,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月18日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "dayNumbers": {
       "first": 18,
       "last": 18,
       "text": "第 18 天"
      }
     }
    },
    "c21": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     }
    },
    "c22": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     }
    },
    "c23": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065426840,
      "hi": 1065437039,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 20,
       "last": 27,
       "text": "第 20 天到第 27 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065426840,
      "hi": 1065437039,
      "earliest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c20|{\"basis\":{\"id\":\"t9\",\"kind\":\"telling\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dusk\",\"year\":2025}",
        "c23|{\"basis\":{\"id\":\"t12\",\"kind\":\"telling\"},\"gap\":{\"word\":\"几天\"},\"kind\":\"after\",\"of\":\"c20\",\"quote\":\"几天以后\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 20,
       "last": 27,
       "text": "第 20 天到第 27 天"
      }
     }
    },
    "c24": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065447360,
      "hi": 1065448799,
      "earliest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 35,
       "last": 35,
       "text": "第 35 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065447360,
      "hi": 1065448799,
      "earliest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c24|{\"basis\":{\"id\":\"t13\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第三十五天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 35,
       "last": 35,
       "text": "第 35 天"
      }
     }
    },
    "c25": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065460260,
      "hi": 1065460499,
      "earliest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      },
      "dayNumbers": {
       "first": 43,
       "last": 44,
       "text": "第 43 天到第 44 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065460260,
      "hi": 1065460499,
      "earliest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c25|{\"basis\":{\"id\":\"t14\",\"kind\":\"telling\"},\"day\":13,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第四十三天深夜\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      },
      "dayNumbers": {
       "first": 43,
       "last": 44,
       "text": "第 43 天到第 44 天"
      }
     }
    },
    "c26": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065454560,
      "hi": 1065455999,
      "earliest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月10日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      },
      "dayNumbers": {
       "first": 40,
       "last": 40,
       "text": "第 40 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065454560,
      "hi": 1065455999,
      "earliest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c26|{\"basis\":{\"id\":\"t15\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m10\",\"quote\":\"第四十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年10月10日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      },
      "dayNumbers": {
       "first": 40,
       "last": 40,
       "text": "第 40 天"
      }
     }
    },
    "c27": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     }
    },
    "c28": {
     "start": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     },
     "end": {
      "state": "conflict",
      "statements": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ]
     }
    },
    "c29": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492300,
      "hi": 1065492479,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492300,
      "hi": 1065492479,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c38": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492300,
      "hi": 1065492539,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}",
        "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}",
        "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
       ],
       "total": 2
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492300,
      "hi": 1065492539,
      "earliest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}",
        "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c29|{\"basis\":{\"id\":\"t18\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"dawn\",\"quote\":\"第六十六天清晨\",\"year\":2025}",
        "c38|{\"basis\":{\"id\":\"t23\",\"kind\":\"telling\"},\"gap\":{\"max\":1,\"min\":0,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c29\",\"quote\":\"天刚亮\"}"
       ],
       "total": 2
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c39": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492720,
      "hi": 1065492839,
      "earliest": {
       "refs": [
        "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065492720,
      "hi": 1065492839,
      "earliest": {
       "refs": [
        "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c39|{\"basis\":{\"id\":\"t24\",\"kind\":\"telling\"},\"day\":5,\"kind\":\"date\",\"month\":\"m11\",\"period\":\"noon\",\"quote\":\"中午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年11月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       },
       "day": 5
      },
      "dayNumbers": {
       "first": 66,
       "last": 66,
       "text": "第 66 天"
      }
     }
    },
    "c40": {
     "start": {
      "state": "unconstrained"
     }
    },
    "c41": {
     "start": {
      "state": "unconstrained"
     }
    }
   },
   "l2": {
    "c1": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1050321600,
      "hi": 1050847199,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "text": "公元1997年",
      "from": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      },
      "to": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1050321600,
      "hi": 1050847199,
      "earliest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c1|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"year\":1997}"
       ],
       "total": 1
      },
      "text": "公元1997年",
      "from": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      },
      "to": {
       "year": 1997,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1997
       }
      }
     }
    },
    "c2": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1051372800,
      "hi": 1051898399,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "text": "公元1999年",
      "from": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      },
      "to": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1051372800,
      "hi": 1051898399,
      "earliest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c2|{\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"quote\":\"档案登记的出生年份\",\"year\":1999}"
       ],
       "total": 1
      },
      "text": "公元1999年",
      "from": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      },
      "to": {
       "year": 1999,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1999
       }
      }
     }
    },
    "c3": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1054674720,
      "hi": 1054676159,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "text": "公元2005年4月12日",
      "from": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      },
      "to": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1054674720,
      "hi": 1054676159,
      "earliest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c3|{\"basis\":{\"kind\":\"author\"},\"day\":12,\"kind\":\"date\",\"month\":\"m4\",\"year\":2005}"
       ],
       "total": 1
      },
      "text": "公元2005年4月12日",
      "from": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      },
      "to": {
       "year": 2005,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2005
       },
       "month": {
        "id": "m4",
        "name": "4月"
       },
       "day": 12
      }
     }
    },
    "c4": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1057533120,
      "hi": 1057534559,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "text": "公元2010年9月18日",
      "from": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1057533120,
      "hi": 1057534559,
      "earliest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c4|{\"basis\":{\"kind\":\"author\"},\"day\":18,\"kind\":\"date\",\"month\":\"m9\",\"year\":2010}"
       ],
       "total": 1
      },
      "text": "公元2010年9月18日",
      "from": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      },
      "to": {
       "year": 2010,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2010
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 18
      }
     }
    },
    "c5": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1063982820,
      "hi": 1063983059,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "text": "公元2022年12月",
      "from": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1063982820,
      "hi": 1063983059,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}"
       ],
       "total": 1
      },
      "text": "公元2022年12月",
      "from": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      }
     }
    },
    "c6": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1063987140,
      "hi": 1063997459,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}"
       ],
       "total": 2
      },
      "text": "公元2022年12月25日至公元2023年1月2日",
      "from": {
       "year": 2022,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2022
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 25
      },
      "to": {
       "year": 2023,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2023
       },
       "month": {
        "id": "m1",
        "name": "1月"
       },
       "day": 2
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065038340,
      "hi": 1065575699,
      "earliest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c5|{\"basis\":{\"kind\":\"author\"},\"day\":22,\"kind\":\"date\",\"month\":\"m12\",\"period\":\"deep\",\"quote\":\"三年前冬至夜\",\"year\":2022}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":10,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c5\",\"quote\":\"头七刚过\"}",
        "c6|{\"basis\":{\"kind\":\"author\"},\"kind\":\"lasts\",\"lasts\":{\"max\":3,\"min\":2,\"unit\":\"year\"},\"quote\":\"一住就是快三年\"}"
       ],
       "total": 3
      },
      "text": "公元2024年12月24日至公元2026年1月2日",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 24
      },
      "to": {
       "year": 2026,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2026
       },
       "month": {
        "id": "m1",
        "name": "1月"
       },
       "day": 2
      }
     }
    },
    "c7": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c8": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1064828160,
      "hi": 1064960639,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1064828160,
      "hi": 1064960639,
      "earliest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c8|{\"approx\":true,\"basis\":{\"kind\":\"author\"},\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"大概去年秋天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       }
      }
     }
    },
    "c9": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065047040,
      "hi": 1065048479,
      "earliest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年12月31日",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065047040,
      "hi": 1065048479,
      "earliest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c9|{\"basis\":{\"kind\":\"author\"},\"day\":31,\"kind\":\"date\",\"month\":\"m12\",\"quote\":\"旧历书上的最后一天\",\"year\":2024}"
       ],
       "total": 1
      },
      "text": "公元2024年12月31日",
      "from": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      },
      "to": {
       "year": 2024,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2024
       },
       "month": {
        "id": "m12",
        "name": "12月"
       },
       "day": 31
      }
     }
    },
    "c10": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065089100,
      "hi": 1065182879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "公元2025年",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065089100,
      "hi": 1065182879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c10|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":5,\"unit\":\"month\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"半年前的雨夜\"}"
       ],
       "total": 2
      },
      "text": "公元2025年",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       }
      }
     }
    },
    "c11": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065388620,
      "hi": 1065388799,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "公元2025年8月25日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065388620,
      "hi": 1065388799,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}",
        "c11|{\"basis\":{\"kind\":\"author\"},\"gap\":{\"max\":7,\"min\":7,\"unit\":\"day\"},\"kind\":\"before\",\"of\":\"c12\",\"quote\":\"开学前一周\"}"
       ],
       "total": 2
      },
      "text": "公元2025年8月25日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       },
       "day": 25
      }
     }
    },
    "c12": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065398700,
      "hi": 1065398879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月1日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065398700,
      "hi": 1065398879,
      "earliest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c12|{\"basis\":{\"id\":\"t1\",\"kind\":\"telling\"},\"day\":1,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"dawn\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月1日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 1
      },
      "dayNumbers": {
       "first": 1,
       "last": 1,
       "text": "第 1 天"
      }
     }
    },
    "c13": {
     "start": {
      "state": "unconstrained"
     },
     "end": {
      "state": "unconstrained"
     }
    },
    "c14": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402120,
      "hi": 1065402359,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月3日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402120,
      "hi": 1065402359,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月3日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 3
      },
      "dayNumbers": {
       "first": 3,
       "last": 3,
       "text": "第 3 天"
      }
     }
    },
    "c15": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402360,
      "hi": 1065402899,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402360,
      "hi": 1065402899,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}"
       ],
       "total": 2
      },
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "dayNumbers": {
       "first": 3,
       "last": 4,
       "text": "第 3 天到第 4 天"
      }
     }
    },
    "c43": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402720,
      "hi": 1065403619,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
        "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
        "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
       ],
       "total": 3
      },
      "text": "公元2025年9月4日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 4
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 4
      },
      "dayNumbers": {
       "first": 4,
       "last": 4,
       "text": "第 4 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065402720,
      "hi": 1065403619,
      "earliest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
        "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
       ],
       "total": 3
      },
      "latest": {
       "refs": [
        "c14|{\"basis\":{\"id\":\"t3\",\"kind\":\"telling\"},\"day\":3,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"afternoon\",\"quote\":\"第三天下午\",\"year\":2025}",
        "c15|{\"basis\":{\"id\":\"t4\",\"kind\":\"telling\"},\"gap\":{\"max\":9,\"min\":4,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c14\",\"quote\":\"当天夜里\"}",
        "c43|{\"basis\":{\"id\":\"t25\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":6,\"unit\":\"hour\"},\"kind\":\"after\",\"of\":\"c15\",\"quote\":\"第二天清晨\"}"
       ],
       "total": 3
      },
      "text": "公元2025年9月4日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 4
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 4
      },
      "dayNumbers": {
       "first": 4,
       "last": 4,
       "text": "第 4 天"
      }
     }
    },
    "c44": {
     "start": {
      "state": "ok",
      "anchored": true,
      "lo": 1065411360,
      "hi": 1065412799,
      "earliest": {
       "refs": [
        "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"第十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"第十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月10日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 10
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 10
      },
      "dayNumbers": {
       "first": 10,
       "last": 10,
       "text": "第 10 天"
      }
     },
     "end": {
      "state": "ok",
      "anchored": true,
      "lo": 1065411360,
      "hi": 1065412799,
      "earliest": {
       "refs": [
        "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"第十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "latest": {
       "refs": [
        "c44|{\"basis\":{\"id\":\"t26\",\"kind\":\"telling\"},\"day\":10,\"kind\":\"date\",\"month\":\"m9\",\"quote\":\"第十天\",\"year\":2025}"
       ],
       "total": 1
      },
      "text": "公元2025年9月10日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 10
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       },
       "day": 10
      },
      "dayNumbers": {
       "first": 10,
       "last": 10,
       "text": "第 10 天"
      }
     }
    }
   }
  },
  "ages": {
   "main": {
    "c1": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c2": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c3": {
     "e1": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c4": {
     "e1": {
      "text": "5 岁",
      "kind": "years",
      "min": 5,
      "max": 5
     },
     "e2": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c5": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c6": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c7": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c8": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "13 到 14 岁",
      "kind": "years",
      "min": 13,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c9": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c10": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c11": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c12": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c13": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c14": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c15": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c16": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c17": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c18": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c19": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c20": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c21": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c22": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c23": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c24": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "26 到 28 岁",
      "kind": "years",
      "min": 26,
      "max": 28,
      "disagree": true,
      "hint": "time-age-disagree"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c25": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c26": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c27": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c28": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c29": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c30": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c31": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c32": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c33": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c34": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c35": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c36": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    }
   },
   "l1": {
    "c1": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c2": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c3": {
     "e1": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c4": {
     "e1": {
      "text": "5 岁",
      "kind": "years",
      "min": 5,
      "max": 5
     },
     "e2": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c5": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c6": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c7": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c8": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "13 到 14 岁",
      "kind": "years",
      "min": 13,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c9": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c10": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c11": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c12": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c13": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c14": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c15": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c16": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c17": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c18": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c19": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c20": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c21": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c22": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c23": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c24": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "26 到 28 岁",
      "kind": "years",
      "min": 26,
      "max": 28,
      "disagree": true,
      "hint": "time-age-disagree"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c25": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c26": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c27": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c28": {
     "e1": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e2": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e3": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e4": {
      "text": "不可确定",
      "kind": "conflict"
     },
     "e5": {
      "text": "不可确定",
      "kind": "conflict"
     }
    },
    "c29": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c38": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c39": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "15 岁",
      "kind": "years",
      "min": 15,
      "max": 15
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c40": {
     "e1": {
      "text": null,
      "code": "not-found"
     },
     "e2": {
      "text": null,
      "code": "not-found"
     },
     "e3": {
      "text": null,
      "code": "not-found"
     },
     "e4": {
      "text": null,
      "code": "not-found"
     },
     "e5": {
      "text": null,
      "code": "not-found"
     }
    },
    "c41": {
     "e1": {
      "text": null,
      "code": "not-found"
     },
     "e2": {
      "text": null,
      "code": "not-found"
     },
     "e3": {
      "text": null,
      "code": "not-found"
     },
     "e4": {
      "text": null,
      "code": "not-found"
     },
     "e5": {
      "text": null,
      "code": "not-found"
     }
    }
   },
   "l2": {
    "c1": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c2": {
     "e1": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c3": {
     "e1": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e2": {
      "text": "尚未出生",
      "kind": "notBorn"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c4": {
     "e1": {
      "text": "5 岁",
      "kind": "years",
      "min": 5,
      "max": 5
     },
     "e2": {
      "text": "0 岁",
      "kind": "years",
      "min": 0,
      "max": 0
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c5": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c6": {
     "e1": {
      "text": "17 岁",
      "kind": "years",
      "min": 17,
      "max": 17
     },
     "e2": {
      "text": "12 岁",
      "kind": "years",
      "min": 12,
      "max": 12
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c7": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c8": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "13 到 14 岁",
      "kind": "years",
      "min": 13,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c9": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c10": {
     "e1": {
      "text": "19 岁",
      "kind": "years",
      "min": 19,
      "max": 19
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c11": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c12": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c13": {
     "e1": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e2": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c14": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c15": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c43": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    },
    "c44": {
     "e1": {
      "text": "20 岁",
      "kind": "years",
      "min": 20,
      "max": 20
     },
     "e2": {
      "text": "14 岁",
      "kind": "years",
      "min": 14,
      "max": 14
     },
     "e3": {
      "text": "不知道",
      "kind": "unknown",
      "reason": "birth-ambiguous"
     },
     "e4": {
      "text": "不知道",
      "kind": "unknown"
     },
     "e5": {
      "text": "不知道",
      "kind": "unknown"
     }
    }
   }
  },
  "browse": {
   "top": {
    "kind": "browse",
    "units": [
     {
      "key": "ad",
      "lo": 527040,
      "hi": null,
      "sure": 28,
      "maybe": 0,
      "text": "公元1年1月1日之后",
      "from": {
       "year": 1,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 1
       },
       "month": {
        "id": "m1",
        "name": "1月"
       },
       "day": 1
      }
     }
    ],
    "total": 1,
    "items": [
     {
      "change": "c1",
      "sure": true
     },
     {
      "change": "c2",
      "sure": true
     },
     {
      "change": "c3",
      "sure": true
     },
     {
      "change": "c4",
      "sure": true
     },
     {
      "change": "c5",
      "sure": true
     },
     {
      "change": "c6",
      "sure": true
     },
     {
      "change": "c8",
      "sure": true
     },
     {
      "change": "c9",
      "sure": true
     },
     {
      "change": "c10",
      "sure": true
     },
     {
      "change": "c11",
      "sure": true
     },
     {
      "change": "c12",
      "sure": true
     },
     {
      "change": "c14",
      "sure": true
     },
     {
      "change": "c15",
      "sure": true
     },
     {
      "change": "c16",
      "sure": true
     },
     {
      "change": "c17",
      "sure": true
     },
     {
      "change": "c20",
      "sure": true
     },
     {
      "change": "c23",
      "sure": true
     },
     {
      "change": "c24",
      "sure": true
     },
     {
      "change": "c25",
      "sure": true
     },
     {
      "change": "c26",
      "sure": true
     },
     {
      "change": "c29",
      "sure": true
     },
     {
      "change": "c30",
      "sure": true
     },
     {
      "change": "c31",
      "sure": true
     },
     {
      "change": "c32",
      "sure": true
     },
     {
      "change": "c33",
      "sure": true
     },
     {
      "change": "c34",
      "sure": true
     },
     {
      "change": "c35",
      "sure": true
     },
     {
      "change": "c36",
      "sure": true
     }
    ]
   },
   "year": {
    "kind": "browse",
    "units": [
     {
      "key": 0,
      "lo": 1065048480,
      "hi": 1065093119,
      "sure": 0,
      "maybe": 1,
      "text": "公元2025年1月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m1",
        "name": "1月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m1",
        "name": "1月"
       }
      }
     },
     {
      "key": 1,
      "lo": 1065093120,
      "hi": 1065133439,
      "sure": 0,
      "maybe": 1,
      "text": "公元2025年2月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m2",
        "name": "2月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m2",
        "name": "2月"
       }
      }
     },
     {
      "key": 2,
      "lo": 1065133440,
      "hi": 1065178079,
      "sure": 0,
      "maybe": 1,
      "text": "公元2025年3月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m3",
        "name": "3月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m3",
        "name": "3月"
       }
      }
     },
     {
      "key": 3,
      "lo": 1065178080,
      "hi": 1065221279,
      "sure": 0,
      "maybe": 1,
      "text": "公元2025年4月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m4",
        "name": "4月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m4",
        "name": "4月"
       }
      }
     },
     {
      "key": 7,
      "lo": 1065353760,
      "hi": 1065398399,
      "sure": 1,
      "maybe": 0,
      "text": "公元2025年8月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m8",
        "name": "8月"
       }
      }
     },
     {
      "key": 8,
      "lo": 1065398400,
      "hi": 1065441599,
      "sure": 7,
      "maybe": 0,
      "text": "公元2025年9月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m9",
        "name": "9月"
       }
      }
     },
     {
      "key": 9,
      "lo": 1065441600,
      "hi": 1065486239,
      "sure": 3,
      "maybe": 0,
      "text": "公元2025年10月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       }
      }
     },
     {
      "key": 10,
      "lo": 1065486240,
      "hi": 1065529439,
      "sure": 6,
      "maybe": 0,
      "text": "公元2025年11月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m11",
        "name": "11月"
       }
      }
     },
     {
      "key": 11,
      "lo": 1065529440,
      "hi": 1065574079,
      "sure": 2,
      "maybe": 0,
      "text": "公元2025年12月",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m12",
        "name": "12月"
       }
      }
     }
    ],
    "total": 9,
    "items": [
     {
      "change": "c10",
      "sure": true
     },
     {
      "change": "c11",
      "sure": true
     },
     {
      "change": "c12",
      "sure": true
     },
     {
      "change": "c14",
      "sure": true
     },
     {
      "change": "c15",
      "sure": true
     },
     {
      "change": "c16",
      "sure": true
     },
     {
      "change": "c17",
      "sure": true
     },
     {
      "change": "c20",
      "sure": true
     },
     {
      "change": "c23",
      "sure": true
     },
     {
      "change": "c24",
      "sure": true
     },
     {
      "change": "c25",
      "sure": true
     },
     {
      "change": "c26",
      "sure": true
     },
     {
      "change": "c29",
      "sure": true
     },
     {
      "change": "c30",
      "sure": true
     },
     {
      "change": "c31",
      "sure": true
     },
     {
      "change": "c32",
      "sure": true
     },
     {
      "change": "c33",
      "sure": true
     },
     {
      "change": "c34",
      "sure": true
     },
     {
      "change": "c35",
      "sure": true
     },
     {
      "change": "c36",
      "sure": true
     }
    ]
   },
   "month": {
    "kind": "browse",
    "units": [
     {
      "key": 5,
      "lo": 1065447360,
      "hi": 1065448799,
      "sure": 1,
      "maybe": 0,
      "text": "公元2025年10月5日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 5
      }
     },
     {
      "key": 10,
      "lo": 1065454560,
      "hi": 1065455999,
      "sure": 1,
      "maybe": 0,
      "text": "公元2025年10月10日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 10
      }
     },
     {
      "key": 13,
      "lo": 1065458880,
      "hi": 1065460319,
      "sure": 0,
      "maybe": 1,
      "text": "公元2025年10月13日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 13
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 13
      }
     },
     {
      "key": 14,
      "lo": 1065460320,
      "hi": 1065461759,
      "sure": 0,
      "maybe": 1,
      "text": "公元2025年10月14日",
      "from": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 14
      },
      "to": {
       "year": 2025,
       "era": {
        "id": "ad",
        "name": "公元",
        "year": 2025
       },
       "month": {
        "id": "m10",
        "name": "10月"
       },
       "day": 14
      }
     }
    ],
    "total": 4,
    "items": [
     {
      "change": "c24",
      "sure": true
     },
     {
      "change": "c25",
      "sure": true
     },
     {
      "change": "c26",
      "sure": true
     }
    ]
   }
  },
  "between": [
   {
    "a": "c11",
    "b": "c12",
    "kind": "between",
    "state": "ok",
    "lo": 10080,
    "hi": 10080,
    "text": "7天 到 7天"
   },
   {
    "a": "c5",
    "b": "c12",
    "kind": "between",
    "state": "ok",
    "lo": 1415641,
    "hi": 1416059,
    "text": "983天2时1分 到 983天8时59分"
   },
   {
    "a": "c18",
    "b": "c19",
    "kind": "between",
    "state": "ok",
    "lo": 10080,
    "hi": 10080,
    "text": "7天 到 7天"
   },
   {
    "a": "c29",
    "b": "c32",
    "kind": "between",
    "state": "ok",
    "lo": 371,
    "hi": 819,
    "text": "6时11分 到 13时39分"
   }
  ],
  "calendarSummary": {
   "kind": "calendar",
   "unit": "minute",
   "months": [
    {
     "id": "m1",
     "name": "1月",
     "days": 31
    },
    {
     "id": "m2",
     "name": "2月",
     "days": 28
    },
    {
     "id": "m3",
     "name": "3月",
     "days": 31
    },
    {
     "id": "m4",
     "name": "4月",
     "days": 30
    },
    {
     "id": "m5",
     "name": "5月",
     "days": 31
    },
    {
     "id": "m6",
     "name": "6月",
     "days": 30
    },
    {
     "id": "m7",
     "name": "7月",
     "days": 31
    },
    {
     "id": "m8",
     "name": "8月",
     "days": 31
    },
    {
     "id": "m9",
     "name": "9月",
     "days": 30
    },
    {
     "id": "m10",
     "name": "10月",
     "days": 31
    },
    {
     "id": "m11",
     "name": "11月",
     "days": 30
    },
    {
     "id": "m12",
     "name": "12月",
     "days": 31
    }
   ],
   "eras": [
    {
     "id": "ad",
     "name": "公元",
     "start": 1
    }
   ],
   "periods": [
    {
     "id": "dawn",
     "name": "清晨",
     "from": 5,
     "to": 8
    },
    {
     "id": "morning",
     "name": "上午",
     "from": 8,
     "to": 12
    },
    {
     "id": "noon",
     "name": "中午",
     "from": 12,
     "to": 14
    },
    {
     "id": "afternoon",
     "name": "下午",
     "from": 14,
     "to": 18
    },
    {
     "id": "dusk",
     "name": "傍晚",
     "from": 18,
     "to": 20
    },
    {
     "id": "night",
     "name": "夜里",
     "from": 20,
     "to": 5
    },
    {
     "id": "deep",
     "name": "深夜",
     "from": 23,
     "to": 3
    }
   ],
   "words": {
    "几天": {
     "min": 2,
     "max": 9,
     "unit": "day"
    },
    "几个月": {
     "min": 2,
     "max": 11,
     "unit": "month"
    },
    "几年": {
     "min": 2,
     "max": 9,
     "unit": "year"
    },
    "不久": {
     "min": 0,
     "max": 7,
     "unit": "day"
    },
    "多年": {
     "min": 5,
     "unit": "year"
    }
   },
   "approx": {
    "year": 1,
    "month": 1,
    "day": 1,
    "hour": 1
   }
  },
  "lines": {
   "summary": [
    {
     "id": "l1",
     "name": "第二次的清晨",
     "parent": "main",
     "fork": "c37",
     "type": "rollback",
     "who": "e1",
     "cut": "c29",
     "trigger": "c32",
     "exists": true,
     "unbuildable": null,
     "built": true,
     "resident": false
    },
    {
     "id": "l2",
     "name": "如果那晚他没有开口",
     "parent": "main",
     "fork": "c42",
     "type": "if",
     "cut": "c15",
     "exists": true,
     "unbuildable": null,
     "built": true,
     "resident": false
    }
   ],
   "forks": {
    "l1": {
     "id": "c37",
     "at": "aVV",
     "text": "星瑕把时间倒回文化祭的清晨",
     "line": "l1",
     "name": "第二次的清晨",
     "parent": "main",
     "cut": "c29",
     "trigger": "c32",
     "back": {
      "min": 8,
      "max": 10,
      "unit": "hour"
     },
     "type": "rollback",
     "who": "e1",
     "carry": [
      {
       "entry": "e1",
       "path": "know.知情"
      },
      {
       "entry": "e1",
       "path": "panel.裂纹"
      }
     ]
    },
    "l2": {
     "id": "c42",
     "at": "aEV",
     "text": "如果那晚他什么都没说",
     "line": "l2",
     "name": "如果那晚他没有开口",
     "parent": "main",
     "cut": "c15",
     "type": "if",
     "carry": [],
     "end": "stop",
     "endAt": "c44"
    }
   },
   "wiped": {
    "l1": [
     "c30",
     "c31",
     "c32"
    ]
   },
   "untoldPreview": {
    "l1": [
     "c33",
     "c34",
     "c36"
    ],
    "l2": [
     "c37",
     "c33",
     "c34",
     "c36"
    ]
   },
   "copied": {
    "l1": [
     {
      "from": "c33",
      "to": "c40"
     },
     {
      "from": "c34",
      "to": "c41"
     }
    ]
   }
  },
  "pending": {
   "main": [
    {
     "kind": "time-conflict",
     "statements": [
      "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
      "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
     ],
     "changes": [
      "c21",
      "c27",
      "c28"
     ],
     "details": [
      {
       "change": "c21",
       "text": "二队查封彗的工作室，彗被带走",
       "statement": {
        "basis": {
         "id": "t10",
         "kind": "telling"
        },
        "day": 22,
        "kind": "date",
        "month": "m9",
        "period": "night",
        "quote": "第二十二天的雨夜",
        "year": 2025
       },
       "quote": "第二十二天的雨夜"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 12,
         "min": 0,
         "unit": "hour"
        },
        "kind": "before",
        "of": "c28",
        "quote": "当天夜里，林鸢敲了门"
       },
       "quote": "当天夜里，林鸢敲了门"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 50,
         "min": 50,
         "unit": "day"
        },
        "kind": "after",
        "of": "c21",
        "quote": "彗被带走整整五十天"
       },
       "quote": "彗被带走整整五十天"
      },
      {
       "change": "c28",
       "text": "林鸢深夜敲门：“我知道你是谁”",
       "statement": {
        "basis": {
         "id": "t17",
         "kind": "telling"
        },
        "day": 21,
        "kind": "date",
        "month": "m10",
        "period": "deep",
        "quote": "第五十一天深夜",
        "year": 2025
       },
       "quote": "第五十一天深夜"
      }
     ]
    },
    {
     "kind": "time-placement-mismatch",
     "change": "c26",
     "partner": "c25",
     "count": 1,
     "criterion": "range"
    }
   ],
   "l1": [
    {
     "kind": "time-conflict",
     "statements": [
      "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
      "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":50,\"min\":50,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走整整五十天\"}",
      "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
     ],
     "changes": [
      "c21",
      "c27",
      "c28"
     ],
     "details": [
      {
       "change": "c21",
       "text": "二队查封彗的工作室，彗被带走",
       "statement": {
        "basis": {
         "id": "t10",
         "kind": "telling"
        },
        "day": 22,
        "kind": "date",
        "month": "m9",
        "period": "night",
        "quote": "第二十二天的雨夜",
        "year": 2025
       },
       "quote": "第二十二天的雨夜"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 12,
         "min": 0,
         "unit": "hour"
        },
        "kind": "before",
        "of": "c28",
        "quote": "当天夜里，林鸢敲了门"
       },
       "quote": "当天夜里，林鸢敲了门"
      },
      {
       "change": "c27",
       "text": "门缝下塞进彗的暗号：“我在静默所”",
       "statement": {
        "basis": {
         "id": "t16",
         "kind": "telling"
        },
        "gap": {
         "max": 50,
         "min": 50,
         "unit": "day"
        },
        "kind": "after",
        "of": "c21",
        "quote": "彗被带走整整五十天"
       },
       "quote": "彗被带走整整五十天"
      },
      {
       "change": "c28",
       "text": "林鸢深夜敲门：“我知道你是谁”",
       "statement": {
        "basis": {
         "id": "t17",
         "kind": "telling"
        },
        "day": 21,
        "kind": "date",
        "month": "m10",
        "period": "deep",
        "quote": "第五十一天深夜",
        "year": 2025
       },
       "quote": "第五十一天深夜"
      }
     ]
    },
    {
     "kind": "time-placement-mismatch",
     "change": "c26",
     "partner": "c25",
     "count": 1,
     "criterion": "range"
    }
   ],
   "l2": []
  },
  "conflictFixVariant": {
   "change": "c27",
   "gap": {
    "min": 29,
    "max": 29,
    "unit": "day"
   },
   "consequences": null,
   "pendingAfter": [
    "time-placement-mismatch"
   ],
   "starts": {
    "c21": {
     "state": "ok",
     "anchored": true,
     "lo": 1065429840,
     "hi": 1065430259,
     "earliest": {
      "refs": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":29,\"min\":29,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走二十九天\"}"
      ],
      "total": 3
     },
     "text": "公元2025年9月",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     },
     "dayNumbers": {
      "first": 22,
      "last": 23,
      "text": "第 22 天到第 23 天"
     }
    },
    "c22": {
     "state": "ok",
     "anchored": true,
     "lo": 1065434160,
     "hi": 1065434579,
     "earliest": {
      "refs": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c22|{\"basis\":{\"id\":\"t11\",\"kind\":\"telling\"},\"gap\":{\"max\":3,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"三天后\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":29,\"min\":29,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走二十九天\"}",
       "c22|{\"basis\":{\"id\":\"t11\",\"kind\":\"telling\"},\"gap\":{\"max\":3,\"min\":3,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"三天后\"}"
      ],
      "total": 4
     },
     "text": "公元2025年9月",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m9",
       "name": "9月"
      }
     },
     "dayNumbers": {
      "first": 25,
      "last": 26,
      "text": "第 25 天到第 26 天"
     }
    },
    "c27": {
     "state": "ok",
     "anchored": true,
     "lo": 1065471600,
     "hi": 1065472019,
     "earliest": {
      "refs": [
       "c21|{\"basis\":{\"id\":\"t10\",\"kind\":\"telling\"},\"day\":22,\"kind\":\"date\",\"month\":\"m9\",\"period\":\"night\",\"quote\":\"第二十二天的雨夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":29,\"min\":29,\"unit\":\"day\"},\"kind\":\"after\",\"of\":\"c21\",\"quote\":\"彗被带走二十九天\"}"
      ],
      "total": 2
     },
     "latest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}",
       "c27|{\"basis\":{\"id\":\"t16\",\"kind\":\"telling\"},\"gap\":{\"max\":12,\"min\":0,\"unit\":\"hour\"},\"kind\":\"before\",\"of\":\"c28\",\"quote\":\"当天夜里，林鸢敲了门\"}"
      ],
      "total": 2
     },
     "text": "公元2025年10月",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      }
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      }
     },
     "dayNumbers": {
      "first": 51,
      "last": 52,
      "text": "第 51 天到第 52 天"
     }
    },
    "c28": {
     "state": "ok",
     "anchored": true,
     "lo": 1065471780,
     "hi": 1065472019,
     "earliest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ],
      "total": 1
     },
     "latest": {
      "refs": [
       "c28|{\"basis\":{\"id\":\"t17\",\"kind\":\"telling\"},\"day\":21,\"kind\":\"date\",\"month\":\"m10\",\"period\":\"deep\",\"quote\":\"第五十一天深夜\",\"year\":2025}"
      ],
      "total": 1
     },
     "text": "公元2025年10月",
     "from": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      }
     },
     "to": {
      "year": 2025,
      "era": {
       "id": "ad",
       "name": "公元",
       "year": 2025
      },
      "month": {
       "id": "m10",
       "name": "10月"
      }
     },
     "dayNumbers": {
      "first": 51,
      "last": 52,
      "text": "第 51 天到第 52 天"
     }
    }
   }
  },
  "forkTimeMismatchVariant": {
   "back": {
    "min": 30,
    "max": 30,
    "unit": "day"
   },
   "items": [
    {
     "kind": "fork-time-mismatch",
     "line": "l1",
     "fork": "c37",
     "change": "c29",
     "reason": "cut-after-back"
    }
   ]
  }
 },
 "readings": [
  {
   "text": "第十天下午",
   "ref": "c15",
   "candidates": [
    {
     "statement": {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "jin",
      "day": 35,
      "period": "afternoon",
      "quote": "第十天下午",
      "basis": {
       "kind": "author"
      }
     },
     "rule": "day-number",
     "assumed": []
    }
   ]
  },
  {
   "text": "三天后",
   "ref": "c15",
   "candidates": [
    {
     "statement": {
      "kind": "after",
      "of": "c15",
      "gap": {
       "min": 3,
       "max": 3,
       "unit": "day"
      },
      "quote": "三天后",
      "basis": {
       "kind": "author"
      }
     },
     "rule": "relative",
     "assumed": []
    }
   ]
  },
  {
   "text": "几天以后",
   "ref": "c15",
   "candidates": [
    {
     "statement": {
      "kind": "after",
      "of": "c15",
      "gap": {
       "word": "几天"
      },
      "quote": "几天以后",
      "basis": {
       "kind": "author"
      }
     },
     "rule": "fuzzy",
     "assumed": []
    }
   ]
  },
  {
   "text": "星纪21年金月26日",
   "ref": "c15",
   "candidates": [
    {
     "statement": {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "jin",
      "day": 26,
      "quote": "星纪21年金月26日",
      "basis": {
       "kind": "author"
      }
     },
     "rule": "date",
     "assumed": []
    }
   ]
  },
  {
   "text": "星纪18年夜月18日深夜",
   "ref": "c15",
   "candidates": [
    {
     "statement": {
      "kind": "date",
      "era": "xing",
      "year": 18,
      "month": "ye",
      "day": 18,
      "period": "deep",
      "quote": "星纪18年夜月18日深夜",
      "basis": {
       "kind": "author"
      }
     },
     "rule": "date",
     "assumed": []
    }
   ]
  },
  {
   "text": "同一天",
   "ref": "c15",
   "candidates": []
  },
  {
   "text": "第二天",
   "ref": "c15",
   "candidates": [
    {
     "statement": {
      "kind": "date",
      "era": "xing",
      "year": 21,
      "month": "jin",
      "day": 27,
      "quote": "第二天",
      "basis": {
       "kind": "author"
      }
     },
     "rule": "day-number",
     "assumed": []
    }
   ]
  },
  {
   "text": "半年前",
   "ref": "c15",
   "candidates": [
    {
     "statement": {
      "kind": "before",
      "of": "c15",
      "gap": {
       "min": 5,
       "max": 5,
       "unit": "month"
      },
      "quote": "半年前",
      "basis": {
       "kind": "author"
      }
     },
     "rule": "relative",
     "assumed": []
    }
   ]
  },
  {
   "text": "打仗的那两年",
   "ref": "c15",
   "candidates": []
  },
  {
   "text": "夜月三十七日",
   "ref": "c15",
   "candidates": []
  }
 ],
 "invalidCalendar": {
  "calendar": {
   "version": 0,
   "unit": "minute",
   "hoursPerDay": 24,
   "minutesPerHour": 60,
   "months": [
    {
     "id": "shuang",
     "name": "霜月",
     "days": 36
    },
    {
     "id": "xue",
     "name": "雪月",
     "days": 36
    },
    {
     "id": "rong",
     "name": "融月",
     "days": 36
    },
    {
     "id": "hua",
     "name": "花月",
     "days": 36
    },
    {
     "id": "yu",
     "name": "雨月",
     "days": 36
    },
    {
     "id": "yan",
     "name": "炎月",
     "days": 36
    },
    {
     "id": "jin",
     "name": "金月",
     "days": 36
    },
    {
     "id": "sui",
     "name": "穗月",
     "days": 36
    },
    {
     "id": "ku",
     "name": "枯月",
     "days": 36
    },
    {
     "id": "shuang",
     "name": "夜月",
     "days": 0
    }
   ],
   "leap": [
    {
     "every": 4,
     "offset": 4,
     "months": {
      "frost": 37
     }
    }
   ],
   "eras": [
    {
     "id": "wang",
     "name": "王历",
     "start": 1
    },
    {
     "id": "xing",
     "name": "星纪",
     "start": 601
    }
   ],
   "periods": [
    {
     "id": "dawn",
     "name": "清晨",
     "from": 5,
     "to": 8
    },
    {
     "id": "morning",
     "name": "上午",
     "from": 8,
     "to": 12
    },
    {
     "id": "noon",
     "name": "中午",
     "from": 12,
     "to": 14
    },
    {
     "id": "afternoon",
     "name": "下午",
     "from": 14,
     "to": 18
    },
    {
     "id": "dusk",
     "name": "傍晚",
     "from": 18,
     "to": 20
    },
    {
     "id": "night",
     "name": "夜里",
     "from": 20,
     "to": 5
    },
    {
     "id": "deep",
     "name": "深夜",
     "from": 23,
     "to": 3
    }
   ]
  },
  "result": {
   "ok": false,
   "problems": [
    {
     "path": "/version",
     "code": "calendar-invalid",
     "message": "version must be a positive integer"
    },
    {
     "path": "/months/9/id",
     "code": "calendar-invalid",
     "message": "month id \"shuang\" appears twice"
    },
    {
     "path": "/months/9/days",
     "code": "calendar-invalid",
     "message": "days must be a positive integer"
    },
    {
     "path": "/leap/0/offset",
     "code": "calendar-invalid",
     "message": "offset must be an integer from 0 to every - 1"
    },
    {
     "path": "/leap/0/months/frost",
     "code": "calendar-invalid",
     "message": "month \"frost\" is not in months"
    }
   ]
  }
 }
};
