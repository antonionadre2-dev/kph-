import test from 'node:test';
import assert from 'node:assert/strict';
import {AVAILABILITY_RULES, WORK_TIME_ZONE, addCalendarDays, createNightShift, getDayWindow, interJobBufferMinutes, isCalendarDate, zurichDateTime, type Zone} from '../src/availability/rules.ts';

test('calendar validation accepts actual Gregorian dates and rejects normalization or loose parsing', () => {
  for (const value of ['2026-12-14','2028-02-29','2000-02-29','0001-01-01','9999-12-31']) assert.equal(isCalendarDate(value), true, value);
  for (const value of [null,undefined,20261214,{},'2026-2-14','2026-02-29','1900-02-29','2026-04-31','2026-00-10','2026-13-01','2026-12-00','0000-01-01','2026-12-14T00:00:00Z']) assert.equal(isCalendarDate(value), false, String(value));
});

test('calendar-day arithmetic preserves leap days and month/year boundaries independently of DST', () => {
  assert.equal(addCalendarDays('2028-02-28',1),'2028-02-29');
  assert.equal(addCalendarDays('2028-02-29',1),'2028-03-01');
  assert.equal(addCalendarDays('2026-12-31',1),'2027-01-01');
  assert.equal(addCalendarDays('2027-01-01',-1),'2026-12-31');
  assert.equal(addCalendarDays('2026-03-28',2),'2026-03-30');
  assert.equal(addCalendarDays('2026-10-26',-2),'2026-10-24');
  assert.equal(addCalendarDays('0099-12-31',1),'0100-01-01');
  assert.equal(addCalendarDays('2026-12-14',0),'2026-12-14');
  for (const delta of [0.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>addCalendarDays('2026-12-14',delta),RangeError);
  assert.throws(()=>addCalendarDays('2026-02-29',1),RangeError);
  assert.throws(()=>addCalendarDays('0001-01-01',-1),RangeError);
  assert.throws(()=>addCalendarDays('9999-12-31',1),RangeError);
});

test('Zurich wall-clock conversion uses the date-specific offset and normalizes midnight correctly', () => {
  assert.equal(WORK_TIME_ZONE,'Europe/Zurich');
  assert.equal(zurichDateTime('2026-12-14','08:00'),'2026-12-14T07:00:00.000Z');
  assert.equal(zurichDateTime('2026-07-14','08:00'),'2026-07-14T06:00:00.000Z');
  assert.equal(zurichDateTime('2026-12-14','00:00'),'2026-12-13T23:00:00.000Z');
  assert.equal(zurichDateTime('2026-03-29','01:30'),'2026-03-29T00:30:00.000Z');
  assert.equal(zurichDateTime('2026-03-29','03:30'),'2026-03-29T01:30:00.000Z');
});

test('nonexistent or ambiguous DST minutes and invalid wall-clock values fail explicitly', () => {
  assert.throws(()=>zurichDateTime('2026-03-29','02:30'),{message:'NONEXISTENT_ZURICH_TIME'});
  assert.throws(()=>zurichDateTime('2026-10-25','02:30'),{message:'AMBIGUOUS_ZURICH_TIME'});
  for (const time of ['24:00','7:15','07:60','07:15Z','07:15:00',' 07:15']) assert.throws(()=>zurichDateTime('2026-12-14',time),RangeError);
  assert.throws(()=>zurichDateTime('2026-02-29','07:15'),RangeError);
});

test('one normal night crosses midnight and keeps its originating calendar date', () => {
  assert.deepEqual(createNightShift('2026-12-14'),{date:'2026-12-14',startsAt:'2026-12-14T21:15:00.000Z',endsAt:'2026-12-15T06:15:00.000Z'});
  assert.deepEqual(createNightShift('2026-12-31'),{date:'2026-12-31',startsAt:'2026-12-31T21:15:00.000Z',endsAt:'2027-01-01T06:15:00.000Z'});
});

test('the March night has eight real hours and the October night has ten', () => {
  const spring=createNightShift('2026-03-28'),autumn=createNightShift('2026-10-24');
  assert.deepEqual(spring,{date:'2026-03-28',startsAt:'2026-03-28T21:15:00.000Z',endsAt:'2026-03-29T05:15:00.000Z'});
  assert.deepEqual(autumn,{date:'2026-10-24',startsAt:'2026-10-24T20:15:00.000Z',endsAt:'2026-10-25T06:15:00.000Z'});
  assert.equal(Date.parse(spring.endsAt)-Date.parse(spring.startsAt),8*60*60*1000);
  assert.equal(Date.parse(autumn.endsAt)-Date.parse(autumn.startsAt),10*60*60*1000);
});

test('a wholly free day offers 08:00–18:00 in every zone', () => {
  for (const zone of ['ZH','WI','SH'] as const) assert.deepEqual(getDayWindow('2026-12-14',zone,new Set()),{date:'2026-12-14',dayType:'freeDay',startsAt:'2026-12-14T07:00:00.000Z',endsAt:'2026-12-14T17:00:00.000Z'});
});

test('the day before a night is type B with a zone-specific cutoff', () => {
  const expected={ZH:'2026-12-14T20:15:00.000Z',WI:'2026-12-14T19:45:00.000Z',SH:'2026-12-14T19:15:00.000Z'};
  for (const zone of ['ZH','WI','SH'] as const) assert.deepEqual(getDayWindow('2026-12-14',zone,new Set(['2026-12-14'])),{date:'2026-12-14',dayType:'freeDayWithShift',startsAt:'2026-12-14T07:00:00.000Z',endsAt:expected[zone]});
});

test('Monday night makes Tuesday type A, with no availability before 17:00', () => {
  for (const zone of ['ZH','WI','SH'] as const) assert.deepEqual(getDayWindow('2026-12-15',zone,new Set(['2026-12-14'])),{date:'2026-12-15',dayType:'postNight',startsAt:'2026-12-15T16:00:00.000Z',endsAt:'2026-12-15T20:00:00.000Z'});
});

test('a post-night day with another night applies both the 21:00 cap and the travel buffer', () => {
  const expected={ZH:'2026-12-15T20:00:00.000Z',WI:'2026-12-15T19:45:00.000Z',SH:'2026-12-15T19:15:00.000Z'};
  for (const zone of ['ZH','WI','SH'] as const) assert.deepEqual(getDayWindow('2026-12-15',zone,new Set(['2026-12-14','2026-12-15'])),{date:'2026-12-15',dayType:'postNight',startsAt:'2026-12-15T16:00:00.000Z',endsAt:expected[zone]});
});

test('the first three post-night afternoons remain available but the fourth is blocked', () => {
  const shifts=new Set(['2026-12-13','2026-12-14','2026-12-15','2026-12-16']);
  for (const date of ['2026-12-14','2026-12-15','2026-12-16']) {
    const window=getDayWindow(date,'SH',shifts);
    assert.equal(window.dayType,'postNight');assert.notEqual(window.startsAt,null);assert.equal(window.unavailableReason,undefined);
  }
  assert.deepEqual(getDayWindow('2026-12-17','SH',shifts),{date:'2026-12-17',dayType:'postNight',startsAt:null,endsAt:null,unavailableReason:'rest_limit'});
  assert.equal(getDayWindow('2026-12-18','SH',shifts).dayType,'freeDay');
});

test('a break in nights resets the count; unrelated dates do not consume capacity', () => {
  const shifts=new Set(['2026-12-10','2026-12-11','2026-12-13','2026-12-15','2026-12-16','2026-12-17','2027-01-01']);
  const window=getDayWindow('2026-12-18','ZH',shifts);
  assert.equal(window.dayType,'postNight');assert.equal(window.startsAt,'2026-12-18T16:00:00.000Z');assert.equal(window.unavailableReason,undefined);
  assert.equal(getDayWindow('2026-12-20','ZH',shifts).dayType,'freeDay');
});

test('post-night classification and rest counts carry across a calendar year', () => {
  assert.deepEqual(getDayWindow('2027-01-01','SH',new Set(['2026-12-31','2027-01-01'])),{date:'2027-01-01',dayType:'postNight',startsAt:'2027-01-01T16:00:00.000Z',endsAt:'2027-01-01T19:15:00.000Z'});
  assert.equal(getDayWindow('2027-01-02','ZH',new Set(['2026-12-29','2026-12-30','2026-12-31','2027-01-01'])).unavailableReason,'rest_limit');
});

test('windows after each DST transition remain tied to Zurich local time', () => {
  assert.deepEqual(getDayWindow('2026-03-29','SH',new Set(['2026-03-28','2026-03-29'])),{date:'2026-03-29',dayType:'postNight',startsAt:'2026-03-29T15:00:00.000Z',endsAt:'2026-03-29T18:15:00.000Z'});
  assert.deepEqual(getDayWindow('2026-10-25','SH',new Set(['2026-10-24','2026-10-25'])),{date:'2026-10-25',dayType:'postNight',startsAt:'2026-10-25T16:00:00.000Z',endsAt:'2026-10-25T19:15:00.000Z'});
  assert.deepEqual(getDayWindow('2026-07-14','ZH',new Set()),{date:'2026-07-14',dayType:'freeDay',startsAt:'2026-07-14T06:00:00.000Z',endsAt:'2026-07-14T16:00:00.000Z'});
});

test('inter-job buffers cover all zone pairs and are symmetric', () => {
  const cases:[Zone,Zone,number][]=[['ZH','ZH',30],['WI','WI',30],['SH','SH',30],['ZH','WI',45],['WI','ZH',45],['WI','SH',45],['SH','WI',45],['SH','ZH',60],['ZH','SH',60]];
  for(const [first,second,minutes] of cases) assert.equal(interJobBufferMinutes(first,second),minutes,first+'–'+second);
});

test('rules do not mutate calendar inputs and reject invalid dates or runtime zones', () => {
  const shifts=new Set(['2026-12-14']),before=[...shifts];
  getDayWindow('2026-12-15','SH',shifts);assert.deepEqual([...shifts],before);
  assert.throws(()=>getDayWindow('2026-02-29','ZH',shifts),RangeError);
  assert.throws(()=>getDayWindow('2026-12-15','invalid' as Zone,shifts),RangeError);
  assert.throws(()=>getDayWindow('2026-12-15','ZH',new Set(['2026-02-29'])),RangeError);
  assert.throws(()=>interJobBufferMinutes('invalid' as Zone,'ZH'),RangeError);
  assert.ok(Object.isFrozen(AVAILABILITY_RULES));assert.ok(Object.isFrozen(AVAILABILITY_RULES.eveningWindow));assert.ok(Object.isFrozen(AVAILABILITY_RULES.preShiftBufferMin));assert.ok(Object.isFrozen(AVAILABILITY_RULES.interJobBufferMin));
});
