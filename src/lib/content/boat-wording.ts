import type { Rules } from './l-text'

/** «يخت» → «قارب درجة أولى» (owner via Mr. Saeed). Longest phrases first. */
export const BOAT: Rules = {
  ar: [
    ['رحلة نوسا بينيدا الفاخرة باليخت', 'رحلة نوسا بينيدا الفاخرة بقارب الدرجة الأولى'],
    ['يخت جديد من الدرجة الأولى', 'قارب درجة أولى جديد'],
    // «الدرجة الأولى – …» already says first class: keep «فاخر» there.
    ['الدرجة الأولى – قارب درجة أولى بمجموعة صغيرة', 'الدرجة الأولى – قارب فاخر بمجموعة صغيرة'],
    ['الدرجة الأولى – يخت فاخر', 'الدرجة الأولى – قارب فاخر'],
    ['يخت فاخر', 'قارب درجة أولى'],
    ['يخت جديد', 'قارب درجة أولى جديد'],
    ['أحدث يخت', 'أحدث قارب'],
    ['باليخت', 'بالقارب'],
    ['اليخت', 'القارب'],
    ['يخوت', 'قوارب'],
    ['يخت', 'قارب'],
  ],
  en: [
    ['Nusa Penida Luxury Yacht Day', 'Nusa Penida Luxury First-Class Boat Day'],
    ['first-class yacht', 'first-class boat'],
    ['Small-Group Yacht', 'Small-Group Boat'],
    ['New yacht', 'New first-class boat'],
    ['Yachts', 'Boats'],
    ['yachts', 'boats'],
    ['Yacht', 'Boat'],
    ['yacht', 'boat'],
  ],
  id: [
    ['Nusa Penida dengan Yacht Mewah', 'Nusa Penida dengan Kapal First Class'],
    ['yacht first class', 'kapal first class'],
    ['Yacht Grup Kecil', 'Kapal Grup Kecil'],
    ['Yacht baru', 'Kapal first class baru'],
    ['Yacht', 'Kapal'],
    ['yacht', 'kapal'],
  ],
}
