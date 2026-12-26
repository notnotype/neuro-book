(() => {
  var __defProp = Object.defineProperty;
  var __returnValue = (v) => v;
  function __exportSetter(name, newValue) {
    this[name] = __returnValue.bind(null, newValue);
  }
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, {
        get: all[name],
        enumerable: true,
        configurable: true,
        set: __exportSetter.bind(all, name)
      });
  };

  // packages/nb-time/src/index.ts
  var exports_src = {};
  __export(exports_src, {
    BROWSE_LIMIT: () => BROWSE_LIMIT,
    DEFAULT_FUZZY: () => DEFAULT_FUZZY,
    GREGORIAN: () => GREGORIAN,
    MAX_ABS_YEAR: () => MAX_ABS_YEAR,
    MAX_CYCLES_PER_COMPONENT: () => MAX_CYCLES_PER_COMPONENT,
    MAX_CYCLE_MONTHS: () => MAX_CYCLE_MONTHS,
    MAX_STATEMENT_QUOTE: () => MAX_STATEMENT_QUOTE,
    ageAt: () => ageAt,
    assembleNetwork: () => assembleNetwork,
    browse: () => browse,
    calendarSummary: () => calendarSummary,
    chapterHull: () => chapterHull,
    compileCalendar: () => compileCalendar,
    dateOfDayNumber: () => dateOfDayNumber,
    dateRange: () => dateRange,
    dayNumbers: () => dayNumbers,
    dayOneProblem: () => dayOneProblem,
    dayOneTick: () => dayOneTick,
    during: () => during,
    formatRange: () => formatRange,
    formatSpan: () => formatSpan,
    formatTick: () => formatTick,
    gapProblem: () => gapProblem,
    gapRange: () => gapRange,
    levelsOf: () => levelsOf,
    lowerStatement: () => lowerStatement,
    mod: () => mod,
    placementMismatches: () => placementMismatches,
    readChineseTime: () => readChineseTime,
    readNumber: () => readNumber,
    resolveFuzzy: () => resolveFuzzy,
    solveNetwork: () => solveNetwork,
    timeParts: () => timeParts,
    unitTooFine: () => unitTooFine,
    validateCalendar: () => validateCalendar,
    validateStatements: () => validateStatements
  });

  // packages/nb-time/src/calendar.ts
  var MAX_ABS_YEAR = 1e7;
  var MAX_CYCLE_MONTHS = 2000000;
  var GREGORIAN = {
    version: 1,
    unit: "minute",
    hoursPerDay: 24,
    minutesPerHour: 60,
    months: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((days, index) => ({ id: `m${String(index + 1)}`, name: `${String(index + 1)}月`, days })),
    leap: [{ every: 4, months: { m2: 29 } }, { every: 100, months: { m2: 28 } }, { every: 400, months: { m2: 29 } }],
    eras: [{ id: "ad", name: "公元", start: 1 }],
    periods: []
  };
  var isPositiveInteger = (value) => Number.isInteger(value) && value > 0;
  var gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
  var mod = (value, divisor) => (value % divisor + divisor) % divisor;
  function validateCalendar(raw) {
    const problems = [];
    const fail = (path, message) => problems.push({ path, code: "calendar-invalid", message });
    if (raw === null || typeof raw !== "object" || Array.isArray(raw))
      return { ok: false, problems: [{ path: "", code: "calendar-invalid", message: "calendar must be an object" }] };
    const value = raw;
    if (!isPositiveInteger(value.version))
      fail("/version", "version must be a positive integer");
    if (!["minute", "hour", "day"].includes(value.unit))
      fail("/unit", "unit must be minute, hour or day");
    for (const key of ["hoursPerDay", "minutesPerHour"])
      if (!isPositiveInteger(value[key]))
        fail(`/${key}`, `${key} must be a positive integer`);
    const months = Array.isArray(value.months) ? value.months : null;
    if (months === null || months.length === 0)
      fail("/months", "months must be a non-empty list");
    const monthIds = new Set;
    for (const [index, month] of (months ?? []).entries()) {
      const item = month;
      if (item === null || typeof item !== "object" || typeof item.id !== "string" || item.id === "" || typeof item.name !== "string") {
        fail(`/months/${String(index)}`, "a month is {id, name, days}");
        continue;
      }
      if (monthIds.has(item.id))
        fail(`/months/${String(index)}/id`, `month id "${item.id}" appears twice`);
      monthIds.add(item.id);
      if (!isPositiveInteger(item.days))
        fail(`/months/${String(index)}/days`, "days must be a positive integer");
    }
    const leap = value.leap === undefined ? [] : Array.isArray(value.leap) ? value.leap : null;
    if (leap === null)
      fail("/leap", "leap must be a list");
    let cycle = 1;
    for (const [index, rule] of (leap ?? []).entries()) {
      const item = rule;
      if (item === null || typeof item !== "object" || !isPositiveInteger(item.every)) {
        fail(`/leap/${String(index)}/every`, "every must be a positive integer");
        continue;
      }
      const offset = item.offset ?? 0;
      if (!Number.isInteger(offset) || offset < 0 || offset >= item.every)
        fail(`/leap/${String(index)}/offset`, "offset must be an integer from 0 to every - 1");
      if (item.months === null || typeof item.months !== "object")
        fail(`/leap/${String(index)}/months`, "months must map month ids to days");
      else
        for (const [id, days] of Object.entries(item.months)) {
          if (!monthIds.has(id))
            fail(`/leap/${String(index)}/months/${id}`, `month "${id}" is not in months`);
          else if (!isPositiveInteger(days))
            fail(`/leap/${String(index)}/months/${id}`, "days must be a positive integer");
        }
      cycle = cycle / gcd(cycle, item.every) * item.every;
      if (cycle * Math.max(monthIds.size, 1) > MAX_CYCLE_MONTHS) {
        fail("/leap", `the leap cycle times the number of months must not exceed ${String(MAX_CYCLE_MONTHS)}`);
        break;
      }
    }
    const eras = value.eras === undefined ? [] : Array.isArray(value.eras) ? value.eras : null;
    if (eras === null)
      fail("/eras", "eras must be a list");
    const eraIds = new Set;
    let previousStart = Number.NEGATIVE_INFINITY;
    for (const [index, era] of (eras ?? []).entries()) {
      const item = era;
      if (item === null || typeof item !== "object" || typeof item.id !== "string" || item.id === "" || typeof item.name !== "string" || !Number.isInteger(item.start)) {
        fail(`/eras/${String(index)}`, "an era is {id, name, start} with an integer start");
        continue;
      }
      if (eraIds.has(item.id))
        fail(`/eras/${String(index)}/id`, `era id "${item.id}" appears twice`);
      eraIds.add(item.id);
      if (Math.abs(item.start) > MAX_ABS_YEAR)
        fail(`/eras/${String(index)}/start`, `start must be within ±${String(MAX_ABS_YEAR)}`);
      if (item.start <= previousStart)
        fail(`/eras/${String(index)}/start`, "eras must be in strictly increasing order of start");
      previousStart = item.start;
    }
    const periods = value.periods === undefined ? [] : Array.isArray(value.periods) ? value.periods : null;
    if (periods === null)
      fail("/periods", "periods must be a list");
    const periodIds = new Set;
    const hours = isPositiveInteger(value.hoursPerDay) ? value.hoursPerDay : 0;
    for (const [index, period] of (periods ?? []).entries()) {
      const item = period;
      if (item === null || typeof item !== "object" || typeof item.id !== "string" || item.id === "" || typeof item.name !== "string") {
        fail(`/periods/${String(index)}`, "a period is {id, name, from, to}");
        continue;
      }
      if (periodIds.has(item.id))
        fail(`/periods/${String(index)}/id`, `period id "${item.id}" appears twice`);
      periodIds.add(item.id);
      if (hours === 0)
        continue;
      for (const key of ["from", "to"]) {
        const hour = item[key];
        if (!Number.isInteger(hour) || hour < 0 || hour >= hours)
          fail(`/periods/${String(index)}/${key}`, `${key} must be an hour from 0 to hoursPerDay - 1`);
      }
    }
    if (problems.length > 0)
      return { ok: false, problems };
    const calendar = value;
    const compiled = compileCalendar(calendar);
    if (compiled.longestYearTicks * (MAX_ABS_YEAR + 1) > Number.MAX_SAFE_INTEGER)
      return { ok: false, problems: [{ path: "", code: "calendar-invalid", message: "a year is too long for the time range: make the unit coarser" }] };
    return { ok: true, calendar };
  }
  function compileCalendar(calendar) {
    const rules = calendar.leap ?? [];
    const cycle = rules.reduce((value, rule) => value / gcd(value, rule.every) * rule.every, 1);
    const ids = calendar.months.map((month) => month.id);
    const table = [];
    const yearDays = [];
    for (let r = 0;r < cycle; r += 1) {
      const days = calendar.months.map((month) => month.days);
      for (const rule of rules) {
        if (mod(r - (rule.offset ?? 0), rule.every) !== 0)
          continue;
        for (const [id, value] of Object.entries(rule.months))
          days[ids.indexOf(id)] = value;
      }
      table.push(days);
      yearDays.push(days.reduce((sum, value) => sum + value, 0));
    }
    const prefixYears = [0];
    for (const days of yearDays)
      prefixYears.push(prefixYears.at(-1) + days);
    const monthCount = calendar.months.length;
    const monthPrefix = new Float64Array(cycle * (monthCount + 1));
    for (let r = 0;r < cycle; r += 1)
      for (let m = 0;m < monthCount; m += 1)
        monthPrefix[r * (monthCount + 1) + m + 1] = monthPrefix[r * (monthCount + 1) + m] + table[r][m];
    let longestYear = 0;
    for (const days of yearDays)
      if (days > longestYear)
        longestYear = days;
    const cycleDays = prefixYears.at(-1);
    const ticksPerMinute = calendar.unit === "minute" ? 1 : 0;
    const ticksPerHour = calendar.unit === "day" ? 0 : calendar.unit === "hour" ? 1 : calendar.minutesPerHour;
    const ticksPerDay = calendar.unit === "day" ? 1 : calendar.hoursPerDay * ticksPerHour;
    const monthIds = new Map(ids.map((id, index) => [id, index]));
    const eras = new Map((calendar.eras ?? []).map((era) => [era.id, era]));
    const periods = new Map((calendar.periods ?? []).map((period) => [period.id, period]));
    const daysBefore = (year) => Math.floor(year / cycle) * cycleDays + prefixYears[mod(year, cycle)];
    const sequences = { year: yearDays, month: table.flat() };
    const windows = new Map;
    const windowSum = (unit, r, extreme) => {
      const key = `${unit}|${String(r)}|${extreme}`;
      const cached = windows.get(key);
      if (cached !== undefined)
        return cached;
      const sequence = sequences[unit];
      let sum = 0;
      for (let index = 0;index < r; index += 1)
        sum += sequence[index];
      let best = sum;
      for (let start = 1;start < sequence.length; start += 1) {
        sum += sequence[(start + r - 1) % sequence.length] - sequence[start - 1];
        best = extreme === "min" ? Math.min(best, sum) : Math.max(best, sum);
      }
      windows.set(key, best);
      return best;
    };
    return {
      calendar,
      ticksPerDay,
      ticksPerHour,
      ticksPerMinute,
      cycle,
      longestYearTicks: longestYear * ticksPerDay,
      monthDays: (year) => table[mod(year, cycle)],
      daysBefore,
      monthStart: (year, month) => daysBefore(year) + monthPrefix[mod(year, cycle) * (monthCount + 1) + month],
      dayParts: (day) => {
        const turns = Math.floor(day / cycleDays);
        const rest = day - turns * cycleDays;
        let low = 0;
        let high = cycle - 1;
        while (low < high) {
          const middle = Math.ceil((low + high) / 2);
          if (prefixYears[middle] <= rest)
            low = middle;
          else
            high = middle - 1;
        }
        let ofYear = rest - prefixYears[low];
        const months = table[low];
        let month = 0;
        while (ofYear >= months[month]) {
          ofYear -= months[month];
          month += 1;
        }
        return { year: turns * cycle + low, month, day: ofYear + 1 };
      },
      spanDays: (unit, n, extreme) => Math.floor(n / sequences[unit].length) * cycleDays + windowSum(unit, n % sequences[unit].length, extreme),
      monthIndex: (id) => monthIds.get(id),
      era: (id) => eras.get(id),
      period: (id) => periods.get(id)
    };
  }
  function dateRange(compiled, date, approx) {
    const result = dateRangeRaw(compiled, date, approx);
    return "invalid" in result || withinTime(compiled, result.lo) && withinTime(compiled, result.hi) ? result : { invalid: "out-of-range" };
  }
  function withinTime(compiled, tick) {
    return Math.abs(tick) <= compiled.longestYearTicks * (MAX_ABS_YEAR + 1);
  }
  function dateRangeRaw(compiled, date, approx) {
    const { calendar } = compiled;
    if (date.day !== undefined && date.month === undefined || (date.period !== undefined || date.hour !== undefined) && date.day === undefined || date.period !== undefined && date.hour !== undefined || date.minute !== undefined && date.hour === undefined)
      return { invalid: "not-contiguous" };
    if (calendar.unit === "day" && (date.hour !== undefined || date.minute !== undefined || date.period !== undefined))
      return { invalid: "unit-too-fine" };
    if (calendar.unit === "hour" && date.minute !== undefined)
      return { invalid: "unit-too-fine" };
    let year = date.year;
    if (date.era !== undefined) {
      const era = compiled.era(date.era);
      if (era === undefined)
        return { invalid: "era-missing" };
      year = era.start + date.year - 1;
    }
    if (!Number.isInteger(year) || Math.abs(year) > MAX_ABS_YEAR)
      return { invalid: "year-out-of-range" };
    const tpd = compiled.ticksPerDay;
    const tph = compiled.ticksPerHour;
    const yearRange = (y) => ({ lo: compiled.daysBefore(y) * tpd, hi: compiled.daysBefore(y + 1) * tpd - 1 });
    if (date.month === undefined) {
      const k = approx?.year ?? 0;
      return { lo: yearRange(year - k).lo, hi: yearRange(year + k).hi, precision: "year" };
    }
    const month = compiled.monthIndex(date.month);
    if (month === undefined)
      return { invalid: "month-missing" };
    const monthCount = calendar.months.length;
    const monthAt = (index) => compiled.monthStart(Math.floor(index / monthCount), mod(index, monthCount));
    const monthIndex = year * monthCount + month;
    if (date.day === undefined) {
      const k = approx?.month ?? 0;
      return { lo: monthAt(monthIndex - k) * tpd, hi: monthAt(monthIndex + k + 1) * tpd - 1, precision: "month" };
    }
    if (!Number.isInteger(date.day) || date.day < 1 || date.day > compiled.monthDays(year)[month])
      return { invalid: "day-out-of-range" };
    const day = compiled.monthStart(year, month) + date.day - 1;
    if (date.period === undefined && date.hour === undefined) {
      const k = approx?.day ?? 0;
      return { lo: (day - k) * tpd, hi: (day + k + 1) * tpd - 1, precision: "day" };
    }
    const hourWidth = (approx?.hour ?? 0) * tph;
    if (date.period !== undefined) {
      const period = compiled.period(date.period);
      if (period === undefined)
        return { invalid: "period-missing" };
      const lo = day * tpd + period.from * tph;
      const hi = period.to > period.from ? day * tpd + period.to * tph - 1 : (day + 1) * tpd + period.to * tph - 1;
      return { lo: lo - hourWidth, hi: hi + hourWidth, precision: "period" };
    }
    const hour = date.hour;
    if (!Number.isInteger(hour) || hour < 0 || hour >= calendar.hoursPerDay)
      return { invalid: "hour-out-of-range" };
    const start = day * tpd + hour * tph;
    if (date.minute === undefined)
      return { lo: start - hourWidth, hi: start + tph - 1 + hourWidth, precision: "hour" };
    if (!Number.isInteger(date.minute) || date.minute < 0 || date.minute >= calendar.minutesPerHour)
      return { invalid: "minute-out-of-range" };
    return { lo: start + date.minute - hourWidth, hi: start + date.minute + hourWidth, precision: "minute" };
  }
  function timeParts(compiled, tick) {
    const day = Math.floor(tick / compiled.ticksPerDay);
    const parts = compiled.dayParts(day);
    const within = tick - day * compiled.ticksPerDay;
    const eras = compiled.calendar.eras ?? [];
    let era;
    for (const item of eras)
      if (item.start <= parts.year)
        era = item;
    return {
      year: parts.year,
      ...era === undefined ? {} : { era, eraYear: parts.year - era.start + 1 },
      month: compiled.calendar.months[parts.month],
      day: parts.day,
      ...compiled.ticksPerHour === 0 ? {} : { hour: Math.floor(within / compiled.ticksPerHour) },
      ...compiled.ticksPerMinute === 0 ? {} : { minute: within % compiled.ticksPerHour }
    };
  }
  // packages/nb-time/src/fuzzy.ts
  var DEFAULT_FUZZY = {
    words: {
      几天: { min: 2, max: 9, unit: "day" },
      几个月: { min: 2, max: 11, unit: "month" },
      几年: { min: 2, max: 9, unit: "year" },
      不久: { min: 0, max: 7, unit: "day" },
      多年: { min: 5, unit: "year" }
    },
    approx: { year: 1, month: 1, day: 1, hour: 1 }
  };
  var UNITS = ["minute", "hour", "day", "month", "year"];
  var CALENDAR_UNIT_RANK = { minute: 0, hour: 1, day: 2 };
  var isNonNegativeInteger = (value) => Number.isInteger(value) && value >= 0;
  function unitTooFine(unit, calendar) {
    return UNITS.indexOf(unit) < CALENDAR_UNIT_RANK[calendar.unit];
  }
  function gapProblem(gap, calendar) {
    if (gap === null || typeof gap !== "object")
      return "a gap is {min?, max?, unit} or {word}";
    const value = gap;
    if ("word" in value)
      return typeof value.word === "string" && value.word !== "" ? null : "word must be text";
    if (!UNITS.includes(value.unit))
      return `unit must be one of ${UNITS.join(", ")}`;
    if (value.min !== undefined && !isNonNegativeInteger(value.min))
      return "min must be a non-negative integer";
    if (value.max !== undefined && !isNonNegativeInteger(value.max))
      return "max must be a non-negative integer";
    if ((value.min ?? 0) > (value.max ?? Number.POSITIVE_INFINITY))
      return "min must not exceed max";
    if (unitTooFine(value.unit, calendar))
      return "the unit is finer than the calendar's smallest unit";
    return null;
  }
  function resolveFuzzy(raw, calendar) {
    const problems = [];
    const words = { ...DEFAULT_FUZZY.words };
    const approx = { ...DEFAULT_FUZZY.approx };
    if (raw === undefined || raw === null)
      return { table: { words, approx }, problems };
    if (typeof raw !== "object" || Array.isArray(raw))
      return { table: { words, approx }, problems: [{ path: "", code: "fuzzy-word-invalid", message: "the fuzzy table must be {words, approx}" }] };
    const value = raw;
    if (value.words !== undefined) {
      if (value.words === null || typeof value.words !== "object" || Array.isArray(value.words))
        problems.push({ path: "/words", code: "fuzzy-word-invalid", message: "words must map words to gaps" });
      else
        for (const [word, gap] of Object.entries(value.words)) {
          const problem = gap !== null && typeof gap === "object" && "word" in gap ? "a word must map to {min?, max?, unit}, not another word" : gapProblem(gap, calendar);
          if (problem === null)
            words[word] = gap;
          else {
            delete words[word];
            problems.push({ path: `/words/${word}`, code: "fuzzy-word-invalid", message: problem });
          }
        }
    }
    if (value.approx !== undefined) {
      const given = value.approx;
      for (const level of ["year", "month", "day", "hour"]) {
        const amount = given?.[level];
        if (amount === undefined)
          continue;
        if (isNonNegativeInteger(amount))
          approx[level] = amount;
        else
          problems.push({ path: `/approx/${level}`, code: "fuzzy-word-invalid", message: `approx.${level} must be a non-negative integer` });
      }
    }
    return { table: { words, approx }, problems };
  }
  function gapRange(compiled, fuzzy, spec) {
    const range = gapRangeRaw(compiled, fuzzy, spec);
    if ("invalid" in range)
      return range;
    return withinTime(compiled, range.lo) && (!Number.isFinite(range.hi) || withinTime(compiled, range.hi)) ? range : { invalid: "out-of-range" };
  }
  function gapRangeRaw(compiled, fuzzy, spec) {
    const gap = "word" in spec ? fuzzy.words[spec.word] : spec;
    if (gap === undefined)
      return { invalid: "word-missing" };
    if (unitTooFine(gap.unit, compiled.calendar))
      return { invalid: "unit-too-fine" };
    const min = gap.min ?? 0;
    const max = gap.max ?? Number.POSITIVE_INFINITY;
    if (gap.unit === "month" || gap.unit === "year") {
      const days = (n, extreme) => compiled.spanDays(gap.unit, n, extreme) * compiled.ticksPerDay;
      return { lo: days(min, "min"), hi: Number.isFinite(max) ? days(max, "max") : Number.POSITIVE_INFINITY };
    }
    const unit = gap.unit === "day" ? compiled.ticksPerDay : gap.unit === "hour" ? compiled.ticksPerHour : compiled.ticksPerMinute;
    return { lo: min * unit, hi: Number.isFinite(max) ? max * unit : Number.POSITIVE_INFINITY };
  }
  // packages/nb-time/src/statements.ts
  var MAX_STATEMENT_QUOTE = 200;
  var SELF_START = { kind: "event", event: "self", edge: "start" };
  function validateStatements(statements, calendar, self) {
    const problems = [];
    const fail = (index, message) => problems.push({ index, code: "invalid-time", message });
    const births = statements.filter((statement) => statement.kind === "birth").length;
    for (const [index, statement] of statements.entries()) {
      switch (statement.kind) {
        case "date": {
          if (!Number.isInteger(statement.year))
            fail(index, "a date needs an integer year");
          if (statement.day !== undefined && statement.month === undefined || (statement.period !== undefined || statement.hour !== undefined) && statement.day === undefined || statement.period !== undefined && statement.hour !== undefined || statement.minute !== undefined && statement.hour === undefined)
            fail(index, "a date must be given level by level from the year (month before day, day before period or hour, hour before minute)");
          if (calendar.unit === "day" && (statement.hour !== undefined || statement.minute !== undefined || statement.period !== undefined))
            fail(index, "the calendar's smallest unit is a day");
          if (calendar.unit === "hour" && statement.minute !== undefined)
            fail(index, "the calendar's smallest unit is an hour");
          break;
        }
        case "after":
        case "before": {
          if (typeof statement.of !== "string" || statement.of === "")
            fail(index, "of must name a story change");
          else if (statement.of === self)
            fail(index, "a statement cannot be relative to its own change");
          if (statement.edge !== undefined && statement.edge !== "start" && statement.edge !== "end")
            fail(index, "edge must be start or end");
          const problem = statement.gap === undefined ? null : gapProblem(statement.gap, calendar);
          if (problem !== null)
            fail(index, problem);
          break;
        }
        case "lasts": {
          const problem = gapProblem(statement.lasts, calendar);
          if (problem !== null)
            fail(index, problem);
          break;
        }
        case "age": {
          const { min, max } = statement.years ?? {};
          if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || min > max)
            fail(index, "years must be {min, max} with 0 <= min <= max");
          break;
        }
        case "birth":
          if (births > 1)
            fail(index, "a change can be the birth of at most one person");
          break;
        case "quote":
          if (typeof statement.quote !== "string" || statement.quote.trim() === "" || /[\r\n\u2028\u2029]/u.test(statement.quote) || statement.quote.length > MAX_STATEMENT_QUOTE)
            fail(index, "a quote-only statement needs a non-empty single-line quote of at most 200 code units");
          break;
        default:
          fail(index, `unknown statement kind "${String(statement.kind)}"`);
      }
    }
    return problems;
  }
  function lowerStatement(statement, compiled, fuzzy) {
    switch (statement.kind) {
      case "date": {
        const range = dateRange(compiled, statement, statement.approx === true ? fuzzy.approx : undefined);
        if ("invalid" in range)
          return { kind: "invalid", reason: range.invalid };
        return { kind: "constraints", constraints: [{ from: { kind: "origin" }, to: SELF_START, lo: range.lo, hi: range.hi }] };
      }
      case "after":
      case "before": {
        const range = statement.gap === undefined ? { lo: 0, hi: Number.POSITIVE_INFINITY } : gapRange(compiled, fuzzy, statement.gap);
        if ("invalid" in range)
          return { kind: "invalid", reason: range.invalid };
        const other = { kind: "event", event: statement.of, edge: statement.edge ?? "start" };
        const [from, to] = statement.kind === "after" ? [other, SELF_START] : [SELF_START, other];
        return { kind: "constraints", constraints: [{ from, to, lo: range.lo, hi: range.hi }] };
      }
      case "lasts": {
        const range = gapRange(compiled, fuzzy, statement.lasts);
        if ("invalid" in range)
          return { kind: "invalid", reason: range.invalid };
        return { kind: "constraints", constraints: [{ from: SELF_START, to: { kind: "event", event: "self", edge: "end" }, lo: range.lo, hi: range.hi }] };
      }
      case "age": {
        const ticks = (n, extreme) => compiled.spanDays("year", n, extreme) * compiled.ticksPerDay;
        if (statement.years.max >= MAX_ABS_YEAR)
          return { kind: "invalid", reason: "out-of-range" };
        return { kind: "constraints", constraints: [{ from: { kind: "birth", who: statement.who }, to: SELF_START, lo: ticks(statement.years.min, "min"), hi: ticks(statement.years.max + 1, "max") - 1 }] };
      }
      case "birth":
        return { kind: "birth", who: statement.who };
      case "quote":
        return { kind: "constraints", constraints: [] };
    }
  }
  // packages/nb-time/src/network.ts
  function assembleNetwork(input) {
    const inSet = new Set(input.events.map((event) => event.id));
    const births = new Map;
    for (const event of input.events) {
      for (const statement of event.statements) {
        if (statement.lowered.kind !== "birth")
          continue;
        const who = input.bodyOf(statement.lowered.who);
        append(births, who, event.id);
      }
    }
    const constraints = [];
    const invalid = [];
    for (const event of input.events) {
      for (const statement of event.statements) {
        const lowered = statement.lowered;
        if (lowered.kind === "invalid") {
          invalid.push({ event: event.id, ref: statement.ref, reason: lowered.reason });
          continue;
        }
        if (lowered.kind === "birth")
          continue;
        const resolved = [];
        let skip = null;
        let involves = [];
        const resolve = (endpoint) => {
          if (endpoint.kind === "origin")
            return endpoint;
          if (endpoint.kind === "birth") {
            const found = births.get(input.bodyOf(endpoint.who)) ?? [];
            if (found.length === 1)
              return { kind: "event", id: found[0], edge: "start" };
            skip = found.length === 0 ? "absent" : "birth-ambiguous";
            involves = found;
            return null;
          }
          const id = endpoint.event === "self" ? event.id : endpoint.event;
          if (inSet.has(id))
            return { kind: "event", id, edge: endpoint.edge };
          skip = input.exists(id) ? "absent" : "target-missing";
          return null;
        };
        for (const template of lowered.constraints) {
          const from = resolve(template.from);
          const to = resolve(template.to);
          if (from === null || to === null)
            break;
          resolved.push({ from, to, lo: template.lo, hi: template.hi, ref: statement.ref });
        }
        if (skip === null)
          constraints.push(...resolved);
        else if (skip !== "absent")
          invalid.push({ event: event.id, ref: statement.ref, reason: skip, ...involves.length === 0 ? {} : { involves } });
      }
    }
    return { events: input.events.map((event) => event.id), constraints, invalid, births };
  }
  var MAX_CYCLES_PER_COMPONENT = 20;
  var BASIS_LIMIT = 20;
  function append(map, key, value) {
    const bucket = map.get(key);
    if (bucket === undefined)
      map.set(key, [value]);
    else
      bucket.push(value);
  }

  class Heap {
    #items = [];
    push(distance, node) {
      const items = this.#items;
      items.push([distance, node]);
      let index = items.length - 1;
      while (index > 0) {
        const parent = index - 1 >> 1;
        if (!less(items[index], items[parent]))
          break;
        [items[index], items[parent]] = [items[parent], items[index]];
        index = parent;
      }
    }
    pop() {
      const items = this.#items;
      if (items.length === 0)
        return;
      const top = items[0];
      const last = items.pop();
      if (items.length > 0) {
        items[0] = last;
        let index = 0;
        for (;; ) {
          const left = index * 2 + 1;
          const right = left + 1;
          let smallest = index;
          if (left < items.length && less(items[left], items[smallest]))
            smallest = left;
          if (right < items.length && less(items[right], items[smallest]))
            smallest = right;
          if (smallest === index)
            break;
          [items[index], items[smallest]] = [items[smallest], items[index]];
          index = smallest;
        }
      }
      return top;
    }
  }
  var less = (a, b) => a[0] < b[0] || a[0] === b[0] && a[1] < b[1];
  function solveNetwork(input) {
    const usesEnd = new Set;
    for (const { from, to } of input.constraints)
      if (from.kind === "event" && to.kind === "event" && from.id === to.id && from.edge === "start" && to.edge === "end")
        usesEnd.add(from.id);
    const startNode = new Map;
    const endNode = new Map;
    const eventOfNode = [];
    for (const id of input.events) {
      startNode.set(id, eventOfNode.length);
      eventOfNode.push(id);
      if (usesEnd.has(id)) {
        endNode.set(id, eventOfNode.length);
        eventOfNode.push(id);
      }
    }
    const placement = new Map(input.events.map((id, index) => [id, index]));
    const nodeOf = (ref) => ref.kind === "origin" ? "origin" : ref.edge === "end" ? endNode.get(ref.id) ?? startNode.get(ref.id) : startNode.get(ref.id);
    const eventCount = eventOfNode.length;
    const parent = Array.from({ length: eventCount }, (_, index) => index);
    const find = (x) => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const union = (a, b) => {
      const [ra, rb] = [find(a), find(b)];
      if (ra !== rb)
        parent[Math.max(ra, rb)] = Math.min(ra, rb);
    };
    for (const [id, end] of endNode)
      union(startNode.get(id), end);
    for (const constraint of input.constraints) {
      const from = nodeOf(constraint.from);
      const to = nodeOf(constraint.to);
      if (from !== "origin" && to !== "origin")
        union(from, to);
    }
    const groups = new Map;
    for (let node = 0;node < eventCount; node += 1) {
      const root = find(node);
      append(groups, root, node);
    }
    const componentOfNode = new Int32Array(eventCount);
    const componentList = [];
    for (const nodes of groups.values()) {
      const id = componentList.length;
      for (const node of nodes)
        componentOfNode[node] = id;
      componentList.push({ nodes, origin: eventCount + id });
    }
    const edgesOf = componentList.map(() => []);
    const constrainedComponents = new Set;
    const selfLoopConflicts = [];
    for (const [index, constraint] of input.constraints.entries()) {
      const fromRaw = nodeOf(constraint.from);
      const toRaw = nodeOf(constraint.to);
      const component = fromRaw !== "origin" ? componentOfNode[fromRaw] : toRaw !== "origin" ? componentOfNode[toRaw] : -1;
      if (component < 0)
        continue;
      constrainedComponents.add(component);
      const from = fromRaw === "origin" ? componentList[component].origin : fromRaw;
      const to = toRaw === "origin" ? componentList[component].origin : toRaw;
      if (from === to) {
        if (constraint.lo > 0 || constraint.hi < 0)
          selfLoopConflicts.push({ component, constraint: index, node: from });
        continue;
      }
      if (Number.isFinite(constraint.hi))
        edgesOf[component].push({ from, to, weight: constraint.hi, constraint: index });
      if (Number.isFinite(constraint.lo))
        edgesOf[component].push({ from: to, to: from, weight: -constraint.lo, constraint: index });
    }
    for (const [id, end] of endNode)
      edgesOf[componentOfNode[end]].push({ from: end, to: startNode.get(id), weight: 0, constraint: -1 });
    const conflicts = [];
    const loopsOf = new Map;
    for (const loop of selfLoopConflicts)
      append(loopsOf, loop.component, loop);
    const components = componentList.map((group, id) => {
      const edges = edgesOf[id];
      if (!constrainedComponents.has(id))
        return { id, nodes: group.nodes, origin: group.origin, anchored: false, root: group.nodes[0], rootEvent: eventOfNode[group.nodes[0]], edges, conflicts: [], potential: new Map, constrained: false };
      const removed = new Set;
      const mine = [];
      for (const { constraint, node } of loopsOf.get(id) ?? []) {
        removed.add(constraint);
        mine.push(conflicts.length);
        conflicts.push({ refs: [input.constraints[constraint].ref], events: [eventOfNode[node]] });
      }
      let potential = new Map;
      for (let attempt = 0;; attempt += 1) {
        const live = edges.filter((edge) => edge.constraint < 0 || !removed.has(edge.constraint));
        const result = bellmanFord([...group.nodes, group.origin], live);
        if (result.cycle === null) {
          potential = result.distance;
          break;
        }
        const constraintIds = [...new Set(result.cycle.filter((edge) => edge.constraint >= 0).map((edge) => edge.constraint))].sort((a, b) => a - b);
        for (const constraint of constraintIds)
          removed.add(constraint);
        mine.push(conflicts.length);
        conflicts.push({
          refs: [...new Set(constraintIds.map((constraint) => input.constraints[constraint].ref))],
          events: [...new Set(result.cycle.flatMap((edge) => [edge.from, edge.to]).filter((node) => node < eventCount).map((node) => eventOfNode[node]))]
        });
        if (mine.length >= MAX_CYCLES_PER_COMPONENT)
          break;
      }
      const anchored = edges.some((edge) => edge.from === group.origin || edge.to === group.origin);
      const root = group.nodes.reduce((best, node) => placement.get(eventOfNode[node]) < placement.get(eventOfNode[best]) ? node : best, group.nodes[0]);
      return { id, nodes: group.nodes, origin: group.origin, anchored, root: startNode.get(eventOfNode[root]), rootEvent: eventOfNode[root], edges, conflicts: mine, potential, constrained: constrainedComponents.has(id) };
    });
    const shortest = new Map;
    const paths = (component, source, reverse) => {
      const key = `${String(component.id)}|${String(source)}|${String(reverse)}`;
      const cached = shortest.get(key);
      if (cached !== undefined)
        return cached;
      const potential = component.potential;
      const adjacency = new Map;
      for (const edge of component.edges) {
        const tail = reverse ? edge.to : edge.from;
        append(adjacency, tail, edge);
      }
      const reduced = (edge) => edge.weight + potential.get(edge.from) - potential.get(edge.to);
      const settled = new Map;
      const heap = new Heap;
      heap.push(0, source);
      for (let item = heap.pop();item !== undefined; item = heap.pop()) {
        const [distance, node] = item;
        if (settled.has(node))
          continue;
        settled.set(node, distance);
        for (const edge of adjacency.get(node) ?? []) {
          const next = reverse ? edge.from : edge.to;
          if (!settled.has(next))
            heap.push(distance + reduced(edge), next);
        }
      }
      const distance = new Map;
      for (const [node, value] of settled)
        distance.set(node, reverse ? value - potential.get(node) + potential.get(source) : value - potential.get(source) + potential.get(node));
      const value = { distance, adjacency };
      shortest.set(key, value);
      return value;
    };
    const tightCache = new Map;
    const tight = (component, source, reverse) => {
      const key = `${String(component.id)}|${String(source)}|${String(reverse)}`;
      const cached = tightCache.get(key);
      if (cached !== undefined)
        return cached;
      const { distance, adjacency } = paths(component, source, reverse);
      const hops = new Map([[source, 0]]);
      const queue = [source];
      for (let head = 0;head < queue.length; head += 1) {
        const node = queue[head];
        for (const edge of (adjacency.get(node) ?? []).slice().sort((a, b) => a.constraint - b.constraint)) {
          const next = reverse ? edge.from : edge.to;
          if (hops.has(next) || !isTight(edge, distance, reverse))
            continue;
          hops.set(next, hops.get(node) + 1);
          queue.push(next);
        }
      }
      const incoming = new Map;
      for (const edge of component.edges) {
        const head = reverse ? edge.from : edge.to;
        append(incoming, head, edge);
      }
      const value = { distance, hops, incoming };
      tightCache.set(key, value);
      return value;
    };
    const isTight = (edge, distance, reverse) => {
      const [tail, head] = reverse ? [edge.to, edge.from] : [edge.from, edge.to];
      const a = distance.get(tail);
      const b = distance.get(head);
      return a !== undefined && b !== undefined && a + edge.weight === b;
    };
    const basisOf = (component, source, target, reverse) => {
      const { distance, hops, incoming: into } = tight(component, source, reverse);
      const refs = [];
      let node = target;
      while (node !== source && hops.has(node)) {
        const incoming = (into.get(node) ?? []).filter((edge) => isTight(edge, distance, reverse) && hops.get(reverse ? edge.to : edge.from) === hops.get(node) - 1).sort((a, b) => a.constraint - b.constraint)[0];
        if (incoming === undefined)
          break;
        if (incoming.constraint >= 0)
          refs.push(input.constraints[incoming.constraint].ref);
        node = reverse ? incoming.to : incoming.from;
      }
      refs.reverse();
      const unique = [...new Set(refs)];
      return { refs: unique.slice(0, BASIS_LIMIT), total: unique.length };
    };
    const componentByEvent = new Map;
    for (const component of components)
      for (const node of component.nodes)
        componentByEvent.set(eventOfNode[node], component);
    const boundsOf = (event, edge) => {
      const component = componentByEvent.get(event);
      if (component === undefined || !component.constrained)
        return { bounds: { state: "unconstrained" } };
      if (component.conflicts.length > 0)
        return { bounds: { state: "conflict", conflicts: component.conflicts } };
      const node = edge === "end" ? endNode.get(event) ?? startNode.get(event) : startNode.get(event);
      const source = component.anchored ? component.origin : component.root;
      const forward = paths(component, source, false).distance.get(node);
      const backward = paths(component, source, true).distance.get(node);
      const bounds = { state: "ok", anchored: component.anchored, ...component.anchored ? {} : { relativeTo: component.rootEvent }, lo: backward === undefined ? Number.NEGATIVE_INFINITY : 0 - backward, hi: forward ?? Number.POSITIVE_INFINITY };
      return { bounds, component, source, node };
    };
    const virtual = new Set(input.virtual ?? []);
    return {
      events: virtual.size === 0 ? input.events : input.events.filter((id) => !virtual.has(id)),
      conflicts,
      component: (event) => componentByEvent.get(event)?.id,
      bounds: (event, edge = "start") => boundsOf(event, edge).bounds,
      range: (event, edge = "start") => {
        const { bounds, component, source, node } = boundsOf(event, edge);
        if (bounds.state !== "ok")
          return bounds;
        return {
          ...bounds,
          earliest: bounds.lo === Number.NEGATIVE_INFINITY ? { refs: [], total: 0 } : basisOf(component, source, node, true),
          latest: bounds.hi === Number.POSITIVE_INFINITY ? { refs: [], total: 0 } : basisOf(component, source, node, false)
        };
      },
      between: (a, b) => {
        const ca = componentByEvent.get(a);
        const cb = componentByEvent.get(b);
        if (ca === undefined || cb === undefined)
          return { state: "unrelated" };
        if (ca.conflicts.length > 0 || cb.conflicts.length > 0)
          return { state: "conflict" };
        if (!ca.constrained || !cb.constrained)
          return a === b ? { state: "ok", lo: 0, hi: 0 } : { state: "unrelated" };
        const [na, nb] = [startNode.get(a), startNode.get(b)];
        if (ca === cb) {
          const hi = paths(ca, na, false).distance.get(nb);
          const back = paths(ca, nb, false).distance.get(na);
          return { state: "ok", lo: back === undefined ? Number.NEGATIVE_INFINITY : 0 - back, hi: hi ?? Number.POSITIVE_INFINITY };
        }
        if (!ca.anchored || !cb.anchored)
          return { state: "unrelated" };
        const ra = paths(ca, ca.origin, false).distance.get(na);
        const la = paths(ca, ca.origin, true).distance.get(na);
        const rb = paths(cb, cb.origin, false).distance.get(nb);
        const lb = paths(cb, cb.origin, true).distance.get(nb);
        const loA = la === undefined ? Number.NEGATIVE_INFINITY : 0 - la;
        const hiA = ra ?? Number.POSITIVE_INFINITY;
        const loB = lb === undefined ? Number.NEGATIVE_INFINITY : 0 - lb;
        const hiB = rb ?? Number.POSITIVE_INFINITY;
        return { state: "ok", lo: loB - hiA, hi: hiB - loA };
      }
    };
  }
  function bellmanFord(nodes, edges) {
    const distance = new Map(nodes.map((node) => [node, 0]));
    const predecessor = new Map;
    const entered = new Map(nodes.map((node) => [node, 1]));
    const outgoing = new Map;
    for (const edge of edges)
      append(outgoing, edge.from, edge);
    const queue = [...nodes].reverse();
    const queued = new Set(queue);
    for (let head = 0;head < queue.length; head += 1) {
      const node = queue[head];
      queued.delete(node);
      for (const edge of outgoing.get(node) ?? []) {
        const candidate = distance.get(node) + edge.weight;
        if (candidate >= distance.get(edge.to))
          continue;
        distance.set(edge.to, candidate);
        predecessor.set(edge.to, edge);
        if (queued.has(edge.to))
          continue;
        const times = entered.get(edge.to) + 1;
        entered.set(edge.to, times);
        if (times > nodes.length) {
          const cycle = predecessorCycle(nodes, predecessor);
          if (cycle !== null)
            return { distance, cycle };
        }
        queued.add(edge.to);
        queue.push(edge.to);
      }
    }
    return { distance, cycle: null };
  }
  function predecessorCycle(nodes, predecessor) {
    const state = new Map;
    for (const [index, start] of nodes.entries()) {
      let node = start;
      while (node !== undefined && !state.has(node)) {
        state.set(node, index);
        node = predecessor.get(node)?.from;
      }
      if (node === undefined || state.get(node) !== index)
        continue;
      const cycle = [];
      let walk = node;
      do {
        const via = predecessor.get(walk);
        cycle.push(via);
        walk = via.from;
      } while (walk !== node);
      return cycle.reverse();
    }
    return null;
  }
  // packages/nb-time/src/format.ts
  var DEPTH = { year: 0, month: 1, day: 2, hour: 3, minute: 4 };
  function levelsOf(compiled, tick, level) {
    const parts = timeParts(compiled, tick);
    const depth = DEPTH[level];
    return {
      year: parts.year,
      ...parts.era === undefined ? {} : { era: { id: parts.era.id, name: parts.era.name, year: parts.eraYear } },
      ...depth >= 1 ? { month: { id: parts.month.id, name: parts.month.name } } : {},
      ...depth >= 2 ? { day: parts.day } : {},
      ...depth >= 3 && parts.hour !== undefined ? { hour: parts.hour } : {},
      ...depth >= 4 && parts.minute !== undefined ? { minute: parts.minute } : {}
    };
  }
  function formatTick(compiled, tick, level) {
    const parts = timeParts(compiled, tick);
    const first = compiled.calendar.eras?.[0];
    const year = parts.era !== undefined ? `${parts.era.name}${String(parts.eraYear)}年` : first !== undefined ? `${first.name}前${String(first.start - parts.year)}年` : `${String(parts.year)}年`;
    if (level === "year")
      return year;
    const month = `${year}${parts.month.name}`;
    if (level === "month")
      return month;
    const day = `${month}${String(parts.day)}日`;
    if (level === "day" || parts.hour === undefined)
      return day;
    const hour = `${day}${String(parts.hour)}时`;
    if (level === "hour" || parts.minute === undefined)
      return hour;
    return `${hour}${String(parts.minute)}分`;
  }
  function formatRange(compiled, lo, hi) {
    if (!Number.isFinite(lo) && !Number.isFinite(hi))
      return { text: "不知道", level: null };
    if (!Number.isFinite(lo))
      return { text: `${formatTick(compiled, hi, "day")}之前`, level: null, to: levelsOf(compiled, hi, "day") };
    if (!Number.isFinite(hi))
      return { text: `${formatTick(compiled, lo, "day")}之后`, level: null, from: levelsOf(compiled, lo, "day") };
    const a = timeParts(compiled, lo);
    const b = timeParts(compiled, hi);
    let level = null;
    if (a.year === b.year) {
      level = "year";
      if (a.month.id === b.month.id) {
        level = "month";
        if (a.day === b.day) {
          level = "day";
          if (a.hour !== undefined && a.hour === b.hour) {
            level = "hour";
            if (a.minute !== undefined && a.minute === b.minute)
              level = "minute";
          }
        }
      }
    }
    if (level === null)
      return { text: `${formatTick(compiled, lo, "day")}至${formatTick(compiled, hi, "day")}`, level, from: levelsOf(compiled, lo, "day"), to: levelsOf(compiled, hi, "day") };
    return { text: formatTick(compiled, lo, level), level, from: levelsOf(compiled, lo, level), to: levelsOf(compiled, hi, level) };
  }
  function formatSpan(compiled, ticks) {
    if (!Number.isFinite(ticks))
      return ticks > 0 ? "无穷久" : "无穷久之前";
    const sign = ticks < 0 ? "-" : "";
    let rest = Math.abs(ticks);
    const days = Math.floor(rest / compiled.ticksPerDay);
    rest -= days * compiled.ticksPerDay;
    const hours = compiled.ticksPerHour === 0 ? 0 : Math.floor(rest / compiled.ticksPerHour);
    const minutes = compiled.ticksPerHour === 0 ? 0 : rest - hours * compiled.ticksPerHour;
    const pieces = [days > 0 ? `${String(days)}天` : "", hours > 0 ? `${String(hours)}时` : "", minutes > 0 ? `${String(minutes)}分` : ""].filter((piece) => piece !== "");
    return `${sign}${pieces.length === 0 ? "0" : pieces.join("")}`;
  }
  // packages/nb-time/src/mismatch.ts
  class Fenwick {
    #tree;
    constructor(size) {
      this.#tree = new Int32Array(size + 1);
    }
    add(index) {
      for (let i = index + 1;i < this.#tree.length; i += i & -i)
        this.#tree[i] += 1;
    }
    prefix(index) {
      let sum = 0;
      for (let i = index + 1;i > 0; i -= i & -i)
        sum += this.#tree[i];
      return sum;
    }
  }
  function placementMismatches(network, constraints, groupOf = () => {
    return;
  }) {
    const sameGroup = (a, b) => {
      const group = groupOf(a);
      return group !== undefined && group === groupOf(b);
    };
    const placement = new Map(network.events.map((id, index) => [id, index]));
    const ranges = new Map;
    for (const id of network.events) {
      const range = network.bounds(id);
      if (range.state === "ok")
        ranges.set(id, range);
    }
    const found = new Map;
    const systems = new Map;
    for (const id of network.events) {
      const range = ranges.get(id);
      if (range === undefined)
        continue;
      const key = range.anchored ? "origin" : `component:${String(network.component(id))}`;
      append(systems, key, id);
    }
    for (const ids of systems.values()) {
      const earliest = [...new Set(ids.map((id) => ranges.get(id).lo))].sort((a, b) => a - b);
      const rank = new Map(earliest.map((value, index) => [value, index]));
      const tree = new Fenwick(earliest.length);
      let best = null;
      let bestOutside = null;
      let seen = 0;
      const earlierOfGroup = new Map;
      for (const id of ids) {
        const range = ranges.get(id);
        const group = groupOf(id);
        const partner = best !== null && sameGroup(best, id) ? bestOutside : best;
        if (partner !== null && range.hi < ranges.get(partner).lo) {
          const upTo = upperIndex(earliest, range.hi);
          const mates = group === undefined ? 0 : (earlierOfGroup.get(group) ?? []).filter((mate) => ranges.get(mate).lo > range.hi).length;
          found.set(id, { partner, count: seen - (upTo < 0 ? 0 : tree.prefix(upTo)) - mates, criterion: "range", partners: new Set });
        }
        if (Number.isFinite(range.lo)) {
          if (best === null || range.lo > ranges.get(best).lo) {
            if (best !== null && !sameGroup(best, id))
              bestOutside = best;
            best = id;
          } else if (!sameGroup(best, id) && (bestOutside === null || range.lo > ranges.get(bestOutside).lo))
            bestOutside = id;
        }
        tree.add(rank.get(range.lo));
        seen += 1;
        if (group !== undefined)
          earlierOfGroup.set(group, [...earlierOfGroup.get(group) ?? [], id]);
      }
    }
    for (const constraint of constraints) {
      if (!(constraint.lo > 0) || constraint.from.kind !== "event" || constraint.to.kind !== "event" || constraint.to.edge !== "start")
        continue;
      const [earlierInTime, laterInTime] = [constraint.from.id, constraint.to.id];
      if (earlierInTime === laterInTime || !ranges.has(earlierInTime) || !ranges.has(laterInTime) || sameGroup(earlierInTime, laterInTime))
        continue;
      if (placement.get(laterInTime) > placement.get(earlierInTime))
        continue;
      const item = found.get(earlierInTime);
      if (item === undefined)
        found.set(earlierInTime, { partner: laterInTime, count: 1, criterion: "statement", partners: new Set([laterInTime]) });
      else if (item.criterion === "statement" && !item.partners.has(laterInTime)) {
        item.partners.add(laterInTime);
        item.count += 1;
        if (ranges.get(laterInTime).lo > ranges.get(item.partner).lo)
          item.partner = laterInTime;
      } else if (item.criterion === "range" && !item.partners.has(laterInTime) && !(ranges.get(laterInTime).lo > ranges.get(earlierInTime).hi)) {
        item.partners.add(laterInTime);
        item.count += 1;
      }
    }
    return network.events.flatMap((id) => {
      const item = found.get(id);
      return item === undefined ? [] : [{ event: id, partner: item.partner, count: item.count, criterion: item.criterion }];
    });
  }
  function upperIndex(sorted, value) {
    let low = 0;
    let high = sorted.length - 1;
    let answer = -1;
    while (low <= high) {
      const middle = low + high >> 1;
      if (sorted[middle] <= value) {
        answer = middle;
        low = middle + 1;
      } else
        high = middle - 1;
    }
    return answer;
  }
  // packages/nb-time/src/queries.ts
  function chapterHull(network, events) {
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    let earliestBy;
    let latestBy;
    let anchored = 0;
    let unanchored = 0;
    let conflict = 0;
    for (const id of events) {
      const range = network.bounds(id);
      if (range.state === "conflict")
        conflict += 1;
      else if (range.state !== "ok" || !range.anchored)
        unanchored += 1;
      else {
        anchored += 1;
        if (earliestBy === undefined || range.lo < lo)
          [lo, earliestBy] = [range.lo, id];
        if (latestBy === undefined || range.hi > hi)
          [hi, latestBy] = [range.hi, id];
      }
    }
    return anchored === 0 ? { range: null, anchored, unanchored, conflict } : { range: { lo, hi }, earliestBy, latestBy, anchored, unanchored, conflict };
  }
  function during(network, from, to) {
    const sure = [];
    const maybe = [];
    for (const id of network.events) {
      const range = network.bounds(id);
      if (range.state !== "ok" || !range.anchored)
        continue;
      if (range.lo >= from && range.hi <= to)
        sure.push(id);
      else if (range.lo <= to && range.hi >= from)
        maybe.push(id);
    }
    return { sure, maybe };
  }
  function ageAt(network, compiled, event, ages, births) {
    if (ages.length > 0) {
      const min = Math.max(...ages.map((age) => age.min));
      const max = Math.min(...ages.map((age) => age.max));
      if (min <= max)
        return { kind: "years", min, max };
      return { kind: "years", min: Math.min(...ages.map((age) => age.min)), max: Math.max(...ages.map((age) => age.max)), disagree: true };
    }
    if (network.bounds(event).state === "conflict")
      return { kind: "conflict" };
    if (births.length === 0)
      return { kind: "unknown" };
    if (births.length > 1)
      return { kind: "unknown", reason: "birth-ambiguous" };
    const span = network.between(births[0], event);
    if (span.state === "conflict")
      return { kind: "conflict" };
    if (span.state !== "ok")
      return { kind: "unknown" };
    if (span.hi < 0)
      return { kind: "notBorn" };
    const lo = Math.max(span.lo, 0);
    const length = (n, extreme) => compiled.spanDays("year", n, extreme) * compiled.ticksPerDay;
    const limit = MAX_ABS_YEAR * 2;
    const firstK = smallest(0, limit, (k) => length(k + 1, "max") > lo);
    if (!Number.isFinite(span.hi))
      return { kind: "atLeast", min: firstK };
    const lastK = smallest(0, limit, (k) => length(k + 1, "min") > span.hi);
    return lastK < firstK ? { kind: "unknown" } : { kind: "years", min: firstK, max: lastK };
  }
  function smallest(low, high, ok) {
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (ok(middle))
        high = middle;
      else
        low = middle + 1;
    }
    return low;
  }
  var BROWSE_LIMIT = 200;
  function browse(network, compiled, path) {
    const tpd = compiled.ticksPerDay;
    const ranges = network.events.flatMap((id) => {
      const range = network.bounds(id);
      return range.state === "ok" && range.anchored && Number.isFinite(range.lo) && Number.isFinite(range.hi) ? [range] : [];
    });
    const count = (unit) => {
      let sure = 0;
      let maybe = 0;
      for (const range of ranges) {
        if (range.lo >= unit.lo && range.hi <= unit.hi)
          sure += 1;
        else if (range.lo <= unit.hi && range.hi >= unit.lo)
          maybe += 1;
      }
      return { ...unit, sure, maybe };
    };
    const yearOf = (tick) => compiled.dayParts(Math.floor(tick / tpd)).year;
    const yearUnit = (year) => ({ key: year, lo: compiled.daysBefore(year) * tpd, hi: compiled.daysBefore(year + 1) * tpd - 1 });
    const years = (from, to) => {
      const spans = ranges.map((range) => [Math.max(from, yearOf(range.lo)), Math.min(to, yearOf(range.hi))]).filter(([a, b]) => a <= b).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const merged = [];
      for (const [a, b] of spans) {
        const last = merged.at(-1);
        if (last !== undefined && a <= last[1] + 1)
          last[1] = Math.max(last[1], b);
        else
          merged.push([a, b]);
      }
      const units = [];
      for (const [a, b] of merged)
        for (let year = a;year <= b && units.length < BROWSE_LIMIT; year += 1)
          units.push(count(yearUnit(year)));
      const total = merged.reduce((sum, [a, b]) => sum + (b - a + 1), 0);
      const scope = Number.isFinite(from) && Number.isFinite(to) ? { lo: yearUnit(from).lo, hi: yearUnit(to).hi } : null;
      return { units, total, scope };
    };
    const eras = compiled.calendar.eras ?? [];
    if (path.year === undefined && path.era === undefined) {
      if (eras.length === 0)
        return { ...years(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY), scope: null };
      const bounds = [{ key: null, from: Number.NEGATIVE_INFINITY, to: eras[0].start - 1 }, ...eras.map((era, index) => ({ key: era.id, from: era.start, to: index + 1 < eras.length ? eras[index + 1].start - 1 : Number.POSITIVE_INFINITY }))];
      const units = bounds.flatMap((era) => {
        const lo = Number.isFinite(era.from) ? yearUnit(era.from).lo : Number.NEGATIVE_INFINITY;
        const hi = Number.isFinite(era.to) ? yearUnit(era.to).hi : Number.POSITIVE_INFINITY;
        const unit = count({ key: era.key, lo, hi });
        return unit.sure + unit.maybe === 0 ? [] : [unit];
      });
      return { units, total: units.length, scope: null };
    }
    if (path.year === undefined) {
      const index = eras.findIndex((era) => era.id === path.era);
      if (index < 0)
        return "not-found";
      return years(eras[index].start, index + 1 < eras.length ? eras[index + 1].start - 1 : Number.POSITIVE_INFINITY);
    }
    const units = [];
    if (path.month === undefined) {
      const days = compiled.monthDays(path.year);
      for (let month = 0;month < days.length; month += 1) {
        const lo = compiled.monthStart(path.year, month) * tpd;
        units.push(count({ key: month, lo, hi: lo + days[month] * tpd - 1 }));
      }
      return { units: units.filter((unit) => unit.sure + unit.maybe > 0), total: units.filter((unit) => unit.sure + unit.maybe > 0).length, scope: yearUnit(path.year) };
    }
    const monthDays = compiled.monthDays(path.year)[path.month];
    if (monthDays === undefined)
      return "not-found";
    const start = compiled.monthStart(path.year, path.month);
    for (let day = 0;day < monthDays; day += 1)
      units.push(count({ key: day + 1, lo: (start + day) * tpd, hi: (start + day + 1) * tpd - 1 }));
    const listed = units.filter((unit) => unit.sure + unit.maybe > 0);
    return { units: listed, total: listed.length, scope: { lo: start * tpd, hi: (start + monthDays) * tpd - 1 } };
  }
  function calendarSummary(calendar, fuzzy) {
    return {
      unit: calendar.unit,
      months: calendar.months.map((month) => ({ id: month.id, name: month.name, days: month.days })),
      eras: (calendar.eras ?? []).map((era) => ({ id: era.id, name: era.name, start: era.start })),
      periods: (calendar.periods ?? []).map((period) => ({ id: period.id, name: period.name, from: period.from, to: period.to })),
      words: fuzzy.words,
      approx: fuzzy.approx
    };
  }
  // packages/nb-time/src/dayone.ts
  function dayOneProblem(compiled, dayOne) {
    const fail = (message) => ({ path: "/dayOne", code: "calendar-invalid", message });
    if (dayOne === null || typeof dayOne !== "object" || Array.isArray(dayOne))
      return fail("dayOne must be a date");
    const value = dayOne;
    for (const key of Object.keys(value))
      if (!["era", "year", "month", "day"].includes(key))
        return fail(`dayOne is a date up to the day, "${key}" is not allowed`);
    if (typeof value.month !== "string" || typeof value.day !== "number")
      return fail("dayOne must be given up to the day");
    if (value.era !== undefined && typeof value.era !== "string")
      return fail("era must be text");
    if (typeof value.year !== "number")
      return fail("year must be an integer");
    const range = dateRange(compiled, value);
    return "invalid" in range ? fail(`dayOne is not a day of the calendar (${range.invalid})`) : null;
  }
  function dayOneTick(compiled, dayOne) {
    const range = dateRange(compiled, dayOne);
    if ("invalid" in range)
      throw new Error(`dayOne is not valid: ${range.invalid}`);
    return range.lo;
  }
  function dateOfDayNumber(compiled, dayOne, n) {
    if (!Number.isSafeInteger(n) || n < 1)
      return null;
    const start = dayOneTick(compiled, dayOne);
    const serial = Math.floor(start / compiled.ticksPerDay) + n - 1;
    const parts = compiled.dayParts(serial);
    const era = dayOne.era === undefined ? undefined : compiled.era(dayOne.era);
    const date = {
      ...era === undefined ? {} : { era: era.id },
      year: era === undefined ? parts.year : parts.year - era.start + 1,
      month: compiled.calendar.months[parts.month].id,
      day: parts.day
    };
    return "invalid" in dateRange(compiled, date) ? null : date;
  }
  function dayNumbers(compiled, dayOne, lo, hi) {
    const start = dayOneTick(compiled, dayOne);
    if (!Number.isFinite(lo) || lo < start)
      return null;
    const dayOf = (tick) => Math.floor((tick - start) / compiled.ticksPerDay) + 1;
    const first = dayOf(lo);
    if (!Number.isFinite(hi))
      return { first, last: null, text: `第 ${String(first)} 天之后` };
    const last = dayOf(hi);
    return { first, last, text: last === first ? `第 ${String(first)} 天` : `第 ${String(first)} 天到第 ${String(last)} 天` };
  }
  // packages/nb-time/src/reading.ts
  var MAX_QUOTE_LENGTH = 200;
  var DIGITS = new Map([["零", 0], ["〇", 0], ["一", 1], ["二", 2], ["两", 2], ["三", 3], ["四", 4], ["五", 5], ["六", 6], ["七", 7], ["八", 8], ["九", 9]]);
  var SMALL_UNITS = new Map([["十", 10], ["百", 100], ["千", 1000]]);
  var NUMBER_CHARS = "0-9零〇一二两三四五六七八九十百千万";
  var NUMBER_TEXT = `[${NUMBER_CHARS}]+`;
  var SPLIT_NUMBER = new RegExp(`[${NUMBER_CHARS}]\\s+[${NUMBER_CHARS}]`, "u");
  var DIGIT_RUN = /^[零〇一二两三四五六七八九]+$/u;
  function readNumber(text) {
    const s = text.normalize("NFKC").trim();
    if (s === "")
      return null;
    if (/^[0-9]+$/u.test(s))
      return safe(Number(s));
    if (DIGIT_RUN.test(s)) {
      if (s.length === 1)
        return DIGITS.get(s);
      if (s.length < 3 || s.includes("两") || DIGITS.get(s[0]) === 0)
        return null;
      return safe(Number([...s].map((char) => DIGITS.get(char)).join("")));
    }
    const wan = s.indexOf("万");
    if (wan < 0)
      return readSection(s);
    const high = readSection(s.slice(0, wan));
    if (high === null || s.indexOf("万", wan + 1) >= 0)
      return null;
    const rest = s.slice(wan + 1);
    if (rest === "")
      return safe(high * 1e4);
    if (/^[一二两三四五六七八九]$/u.test(rest))
      return null;
    const low = readSection(rest);
    return low === null ? null : safe(high * 1e4 + low);
  }
  var safe = (value) => Number.isSafeInteger(value) ? value : null;
  function readSection(s) {
    if (s === "")
      return null;
    let total = 0;
    let digit = null;
    let lastUnit = Number.POSITIVE_INFINITY;
    let zero = false;
    const chars = [...s];
    for (const [index, char] of chars.entries()) {
      const value = DIGITS.get(char);
      if (value !== undefined) {
        if (digit !== null)
          return null;
        if (char === "两" && s !== "两" && chars[index + 1] !== "百" && chars[index + 1] !== "千")
          return null;
        if (value === 0)
          zero = true;
        else
          digit = value;
        continue;
      }
      const unit = SMALL_UNITS.get(char);
      if (unit === undefined || unit >= lastUnit)
        return null;
      if (digit === null) {
        if (unit !== 10 || total !== 0 || lastUnit !== Number.POSITIVE_INFINITY || zero)
          return null;
        digit = 1;
      }
      total += digit * unit;
      digit = null;
      lastUnit = unit;
    }
    if (digit === null)
      return zero ? null : total;
    if (lastUnit === Number.POSITIVE_INFINITY)
      return digit;
    return total + (zero || lastUnit === 10 ? digit : digit * lastUnit / 10);
  }
  var compiledCache = new WeakMap;
  function compiledOf(calendar) {
    let compiled = compiledCache.get(calendar);
    if (compiled === undefined)
      compiledCache.set(calendar, compiled = compileCalendar(calendar));
    return compiled;
  }
  var longestFirst = (items, name) => [...items].sort((a, b) => name(b).length - name(a).length);
  function readChineseTime(text, options) {
    const quote = text.trim();
    if (quote.length > MAX_QUOTE_LENGTH || /[\r\n\u2028\u2029]/u.test(quote))
      return [];
    const normalized = quote.normalize("NFKC");
    if (SPLIT_NUMBER.test(normalized))
      return [];
    const body = normalized.replace(/\s+/gu, "").replace(/[,.;:!?，。；：！？、]+$/u, "");
    if (body === "")
      return [];
    const compiled = compiledOf(options.calendar);
    const dayOne = options.dayOne !== undefined && dayOneProblem(compiled, options.dayOne) === null ? options.dayOne : undefined;
    const context = { calendar: options.calendar, compiled, fuzzy: options.fuzzy ?? DEFAULT_FUZZY, dayOne, ref: options.ref };
    const found = [];
    const accept = (statement, rule, assumed = []) => {
      if (validateStatements([statement], options.calendar).length > 0 || lowerStatement(statement, compiled, context.fuzzy).kind === "invalid")
        return;
      found.push({ statement, rule, assumed });
    };
    const withBasis = (statement) => ({ ...statement, quote, basis: options.basis });
    const simultaneous = readSimultaneous(body, context);
    if (simultaneous !== null)
      accept(withBasis(simultaneous), "simultaneous");
    const approx = APPROX_PREFIX.test(body) || APPROX_SUFFIX.test(body);
    const dateBody = body.replace(APPROX_PREFIX, "").replace(APPROX_SUFFIX, "");
    const dayNumber = readDayNumber(dateBody, context);
    if (dayNumber !== null)
      accept(withBasis({ kind: "date", ...dayNumber, ...approx ? { approx: true } : {} }), "day-number");
    const date = readDate(dateBody, context);
    if (date !== null)
      accept(withBasis({ kind: "date", ...date.parts, ...approx ? { approx: true } : {} }), "date", date.assumed);
    const relative = readRelative(body, context);
    if (relative !== null)
      accept(withBasis(relative.statement), relative.rule);
    return found;
  }
  function readSimultaneous(body, context) {
    if (context.ref === undefined || !/^(?:与此同时|同时|同一时间|同一时刻)$/u.test(body))
      return null;
    return { kind: "after", of: context.ref, gap: { min: 0, max: 0, unit: context.calendar.unit } };
  }
  var APPROX_PREFIX = /^(?:大约|大概|差不多|约)/u;
  var APPROX_SUFFIX = /(?:左右|前后|上下)$/u;
  function readPeriod(rest, context) {
    if (rest === "")
      return {};
    const period = (context.calendar.periods ?? []).find((item) => item.name === rest);
    return period === undefined ? null : { period: period.id };
  }
  function readDayNumber(body, context) {
    const match = new RegExp(`^第(${NUMBER_TEXT})[天日](.*)$`, "u").exec(body);
    if (match === null || context.dayOne === undefined)
      return null;
    const n = readNumber(match[1]);
    const period = readPeriod(match[2], context);
    if (n === null || period === null)
      return null;
    const date = n === 0 ? null : dateOfDayNumber(context.compiled, context.dayOne, n);
    return date === null ? null : { ...date, ...period };
  }
  function readMonth(rest, context) {
    const months = context.calendar.months;
    for (const month of longestFirst(months, (item) => item.name))
      if (rest.startsWith(month.name))
        return { id: month.id, length: month.name.length };
    const match = new RegExp(`^(${NUMBER_TEXT})月`, "u").exec(rest);
    const n = match === null ? null : readNumber(match[1]);
    return match !== null && n !== null && n >= 1 && n <= months.length ? { id: months[n - 1].id, length: match[0].length } : null;
  }
  function readEra(body, calendar) {
    for (const item of longestFirst(calendar.eras ?? [], (candidate) => candidate.name)) {
      if (body.startsWith(item.name))
        return { era: item, rest: body.slice(item.name.length) };
    }
    return { rest: body };
  }
  var ISO_DATE = /^(\d{4})([-/.])(\d{1,2})(?:\2(\d{1,2}))?/u;
  function readIso(rest, calendar) {
    const match = ISO_DATE.exec(rest);
    const month = match === null ? undefined : calendar.months[Number(match[3]) - 1];
    if (match === null || month === undefined)
      return null;
    return { year: Number(match[1]), month: month.id, ...match[4] === undefined ? {} : { day: Number(match[4]) }, rest: rest.slice(match[0].length) };
  }
  var looksLikeYear = (text) => /^[0-9]{4,}$/u.test(text) || /^[零〇一二三四五六七八九]{4,}$/u.test(text);
  function readYmd(body, context, hasEra) {
    let rest = body;
    let year;
    let month;
    let day;
    const yearMatch = new RegExp(`^(${NUMBER_TEXT})年`, "u").exec(rest);
    if (yearMatch !== null) {
      const value = readNumber(yearMatch[1]);
      if (value === null || value < 1)
        return null;
      year = value;
      rest = rest.slice(yearMatch[0].length);
    } else if (hasEra)
      return null;
    const monthMatch = readMonth(rest, context);
    if (monthMatch !== null) {
      month = monthMatch.id;
      rest = rest.slice(monthMatch.length);
    }
    const dayMatch = new RegExp(`^(${NUMBER_TEXT})[日号]`, "u").exec(rest);
    if (dayMatch !== null) {
      const value = readNumber(dayMatch[1]);
      if (value === null)
        return null;
      day = value;
      rest = rest.slice(dayMatch[0].length);
    }
    if (yearMatch !== null && !hasEra && month === undefined && day === undefined && !looksLikeYear(yearMatch[1]))
      return null;
    return { ...year === undefined ? {} : { year }, ...month === undefined ? {} : { month }, ...day === undefined ? {} : { day }, rest };
  }
  function readDate(body, context) {
    const { era, rest } = readEra(body, context.calendar);
    const written = era === undefined && ISO_DATE.test(rest) ? readIso(rest, context.calendar) : readYmd(rest, context, era !== undefined);
    const period = written === null ? null : readPeriod(written.rest, context);
    if (written === null || period === null)
      return null;
    const { month, day } = written;
    let { year } = written;
    let eraId = era?.id;
    const assumed = [];
    if (year === undefined) {
      if (month === undefined || context.dayOne === undefined)
        return null;
      year = context.dayOne.year;
      eraId = context.dayOne.era === undefined ? undefined : context.compiled.era(context.dayOne.era)?.id;
      assumed.push("year");
    }
    return { parts: { ...eraId === undefined ? {} : { era: eraId }, year, ...month === undefined ? {} : { month }, ...day === undefined ? {} : { day }, ...period }, assumed };
  }
  var AFTER_SUFFIXES = ["之后", "以后", "过后", "后"];
  var BEFORE_SUFFIXES = ["之前", "以前", "前"];
  var GAP_UNITS = {
    年: { unit: "year", classifier: false },
    月: { unit: "month", classifier: true },
    天: { unit: "day", classifier: false },
    日: { unit: "day", classifier: false },
    小时: { unit: "hour", classifier: true },
    钟头: { unit: "hour", classifier: true },
    分钟: { unit: "minute", classifier: false }
  };
  var GAP_UNIT_PATTERN = Object.keys(GAP_UNITS).sort((a, b) => b.length - a.length).join("|");
  function readRelative(body, context) {
    if (context.ref === undefined)
      return null;
    let rest = body;
    const lead = /^(?:又过了|过了|隔了)/u.exec(rest);
    if (lead !== null)
      rest = rest.slice(lead[0].length);
    let direction = null;
    for (const [suffixes, name] of [[AFTER_SUFFIXES, "after"], [BEFORE_SUFFIXES, "before"]]) {
      const suffix = suffixes.find((item) => rest.endsWith(item));
      if (suffix === undefined)
        continue;
      direction = name;
      rest = rest.slice(0, -suffix.length);
      break;
    }
    if (lead !== null)
      direction ??= "after";
    if (direction === null || lead !== null && direction !== "after")
      return null;
    const gap = readGap(rest, context);
    if (gap === null)
      return null;
    return { statement: { kind: direction, of: context.ref, gap }, rule: "word" in gap ? "fuzzy" : "relative" };
  }
  function readGap(s, context) {
    if (Object.hasOwn(context.fuzzy.words, s))
      return { word: s };
    const { calendar } = context;
    const monthsPerYear = calendar.months.length;
    const halfYear = monthsPerYear % 2 === 0 ? monthsPerYear / 2 : null;
    if (s === "半年")
      return halfYear === null ? null : { min: halfYear, max: halfYear, unit: "month" };
    if (s === "半天" || s === "半日")
      return calendar.hoursPerDay % 2 === 0 ? { min: calendar.hoursPerDay / 2, max: calendar.hoursPerDay / 2, unit: "hour" } : null;
    if (s === "半小时" || s === "半个小时" || s === "半钟头")
      return calendar.minutesPerHour % 2 === 0 ? { min: calendar.minutesPerHour / 2, max: calendar.minutesPerHour / 2, unit: "minute" } : null;
    const yearAndHalf = new RegExp(`^(${NUMBER_TEXT})年半$`, "u").exec(s);
    if (yearAndHalf !== null) {
      const years = readNumber(yearAndHalf[1]);
      if (years === null || years < 1 || halfYear === null)
        return null;
      return { min: years * monthsPerYear + halfYear, max: years * monthsPerYear + halfYear, unit: "month" };
    }
    const match = new RegExp(`^(${NUMBER_TEXT}(?:[到至]${NUMBER_TEXT})?)(个)?(${GAP_UNIT_PATTERN})(多)?$`, "u").exec(s);
    if (match === null)
      return null;
    const range = readCount(match[1]);
    const unit = GAP_UNITS[match[3]];
    if (range === null || range.min < 1 || match[2] !== undefined && !unit.classifier)
      return null;
    if (match[3] === "月" && match[2] === undefined)
      return null;
    if (match[4] !== undefined)
      return range.min === range.max ? { min: range.min, max: range.min + 1, unit: unit.unit } : null;
    return { min: range.min, max: range.max, unit: unit.unit };
  }
  function readCount(text) {
    const pair = /^([一二两三四五六七八九])([一二两三四五六七八九])$/u.exec(text);
    if (pair !== null) {
      const [low, high] = [DIGITS.get(pair[1]), DIGITS.get(pair[2])];
      if (high > low)
        return { min: low, max: high };
    }
    const [from, to] = text.split(/[到至]/u);
    if (DIGIT_RUN.test(from) && from.length > 1)
      return null;
    if (to !== undefined && DIGIT_RUN.test(to) && to.length > 1)
      return null;
    const min = readNumber(from);
    const max = to === undefined ? min : readNumber(to);
    return min === null || max === null || min > max ? null : { min, max };
  }
  // ../../../../../../tmp/s3/entry.ts
  globalThis.NbTime = exports_src;
})();
