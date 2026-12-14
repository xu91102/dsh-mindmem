/** Question positions selected by sample.py with seed 261116223. Exclude them from retrieval evaluation. */
const positions = [
  [10, 21, 46, 48, 50, 76, 117, 148],
  [1, 5, 10, 25, 28, 53, 58, 70],
  [0, 17, 23, 24, 42, 64, 122, 134],
  [4, 22, 40, 59, 68, 79, 142, 152],
  [6, 30, 40, 48, 67, 70, 75, 102],
  [5, 8, 14, 28, 43, 44, 83, 119],
  [6, 12, 18, 38, 57, 63, 107, 120],
  [11, 24, 44, 55, 75, 77, 148, 174],
  [29, 38, 41, 43, 58, 69, 142, 144],
  [7, 13, 29, 55, 57, 60, 111, 112],
]

export const excludedQuestions: ReadonlySet<string> = new Set(positions.flatMap((questions, history) =>
  questions.map(index => 'conv' + history + '_q' + index)))
