import type { Concept } from "./trace/analysis";

export interface Example {
  id: string;
  title: string;
  /** One line for the picker. */
  blurb: string;
  concepts: Concept[];
  code: string;
  stdin?: string;
  /** What the student meant the program to do: pre-fills "What should it do?". */
  expected: string;
  /** A correct program, shown to watch rather than to debug. */
  clean?: true;
}

const lines = (...xs: string[]) => xs.join("\n") + "\n";

export const EXAMPLES: Example[] = [
  {
    id: "reverse-list",
    title: "Reverse a linked list",
    blurb: "Pointers get rewired, then the result vanishes.",
    concepts: ["state", "none-handling"],
    code: lines(
      "class Node:",
      "    def __init__(self, val, next=None):",
      "        self.val = val",
      "        self.next = next",
      "",
      "def reverse(head):",
      "    prev = None",
      "    cur = head",
      "    while cur:",
      "        nxt = cur.next",
      "        cur.next = prev",
      "        prev = cur",
      "        cur = nxt",
      "    return cur",
      "",
      "def to_list(node):",
      "    out = []",
      "    while node:",
      "        out.append(node.val)",
      "        node = node.next",
      "    return out",
      "",
      "head = Node(1, Node(2, Node(3)))",
      "print(to_list(reverse(head)))",
    ),
    expected: "Print [3, 2, 1].",
  },
  {
    id: "board",
    title: "Tic-tac-toe board",
    blurb: "One move shows up in every row.",
    concepts: ["aliasing"],
    code: lines(
      'board = [[" "] * 3] * 3',
      'board[0][0] = "X"',
      "",
      "for row in board:",
      '    print("|".join(row))',
    ),
    expected: "Only the top-left square should hold an X.",
  },
  {
    id: "binary-search",
    title: "Binary search",
    blurb: "Works for 47, crashes for 99.",
    concepts: ["off-by-one"],
    code: lines(
      "def find(items, target):",
      "    lo, hi = 0, len(items)",
      "    while lo <= hi:",
      "        mid = (lo + hi) // 2",
      "        if items[mid] == target:",
      "            return mid",
      "        elif items[mid] < target:",
      "            lo = mid + 1",
      "        else:",
      "            hi = mid - 1",
      "    return -1",
      "",
      "scores = [12, 25, 31, 47, 58]",
      "print(find(scores, 47))",
      "print(find(scores, 99))",
    ),
    expected: "Print 3, then -1 because 99 is not in the list.",
  },
  {
    id: "factorial",
    title: "Factorial",
    blurb: "Fine for 4, never stops for 0.",
    concepts: ["recursion"],
    code: lines(
      "def fact(n):",
      "    if n == 1:",
      "        return 1",
      "    return n * fact(n - 1)",
      "",
      "print(fact(4))",
      "print(fact(0))",
    ),
    expected: "Print 24, then 1 (0! is 1).",
  },
  {
    id: "remove-failing",
    title: "Drop failing grades",
    blurb: "Some failing grades survive the loop.",
    concepts: ["mutation"],
    code: lines(
      "grades = [45, 38, 72, 50, 29, 88]",
      "for g in grades:",
      "    if g < 50:",
      "        grades.remove(g)",
      "print(grades)",
    ),
    expected: "Print [72, 50, 88].",
  },
  {
    id: "average",
    title: "Average",
    blurb: "The right number prints, then None.",
    concepts: ["return-vs-print"],
    code: lines(
      "def average(nums):",
      "    print(sum(nums) / len(nums))",
      "",
      "result = average([3, 4, 8])",
      'print("Average is", result)',
    ),
    expected: "Print: Average is 5.0",
  },
  {
    id: "countdown",
    title: "Countdown",
    blurb: "Prints 5 forever.",
    concepts: ["infinite-loop", "control-flow"],
    code: lines(
      "n = 5",
      "while n > 0:",
      "    print(n)",
      "n -= 1",
      'print("Liftoff!")',
    ),
    expected: "Print 5, 4, 3, 2, 1, then Liftoff!",
  },
  {
    id: "bst",
    title: "Build a search tree",
    blurb: "Watch a tree grow, call by call.",
    clean: true,
    concepts: ["recursion", "state"],
    code: lines(
      "class Tree:",
      "    def __init__(self, key):",
      "        self.key = key",
      "        self.left = None",
      "        self.right = None",
      "",
      "def insert(node, key):",
      "    if node is None:",
      "        return Tree(key)",
      "    if key < node.key:",
      "        node.left = insert(node.left, key)",
      "    else:",
      "        node.right = insert(node.right, key)",
      "    return node",
      "",
      "root = None",
      "for k in [50, 30, 70, 20, 40]:",
      "    root = insert(root, k)",
      'print("root is", root.key)',
    ),
    expected: "Build a tree with 50 at the root, then print: root is 50",
  },
];

/**
 * Short, correct programs written for predicting, one or two per idea. Used for
 * practice when the AI tutor is not connected, and as a fallback when it is.
 */
export const DRILLS: Example[] = [
  {
    id: "drill-playlist",
    title: "Shared playlist",
    blurb: "Two names, one list, and a real copy.",
    concepts: ["aliasing"],
    code: lines(
      'mine = ["intro", "verse"]',
      "yours = mine",
      'yours.append("chorus")',
      "copy = list(mine)",
      'copy.append("outro")',
      'mine.append("bridge")',
      "print(mine, yours, copy)",
    ),
    expected: "Watch which lists change when one name is used.",
  },
  {
    id: "drill-grid",
    title: "Two ways to build a grid",
    blurb: "The same row twice, or two rows.",
    concepts: ["aliasing"],
    code: lines(
      "row = [0, 0]",
      "grid = [row, row]",
      "grid[1][0] = 5",
      "fresh = [[0, 0] for _ in range(2)]",
      "fresh[1][0] = 5",
      "print(grid, fresh)",
    ),
    expected: "Watch where each change lands.",
  },
  {
    id: "drill-last-three",
    title: "Last three scores",
    blurb: "Where range starts and stops.",
    concepts: ["off-by-one"],
    code: lines(
      "scores = [4, 8, 15, 16, 23, 42]",
      "total = 0",
      "for i in range(len(scores) - 3, len(scores)):",
      "    total += scores[i]",
      "print(total)",
      "count = 0",
      "i = 0",
      "while i <= 3:",
      "    count += 1",
      "    i += 1",
      "print(count)",
    ),
    expected: "Watch the first and last value of i in each loop.",
  },
  {
    id: "drill-digits",
    title: "Sum of digits",
    blurb: "Each call hands its answer to the one above.",
    concepts: ["recursion"],
    code: lines(
      "def digit_sum(n):",
      "    if n < 10:",
      "        return n",
      "    return n % 10 + digit_sum(n // 10)",
      "",
      "print(digit_sum(4096))",
    ),
    expected: "Watch what each call returns, from the deepest one up.",
  },
  {
    id: "drill-queue",
    title: "Queue at the shop",
    blurb: "A list that changes while the loop runs.",
    concepts: ["mutation", "state"],
    code: lines(
      'queue = ["Ana", "Ben", "Cai", "Dee"]',
      "served = []",
      "while queue:",
      "    served.append(queue.pop(0))",
      "    if len(served) == 2:",
      '        queue.append("Eve")',
      "print(served)",
    ),
    expected: "Watch both lists after every pop and append.",
  },
  {
    id: "drill-find-book",
    title: "Find a book",
    blurb: "What a function returns when it never reaches return.",
    concepts: ["none-handling", "return-vs-print"],
    code: lines(
      "def find(shelf, title):",
      "    for book in shelf:",
      "        if book == title:",
      "            return book",
      "",
      'shelf = ["Dune", "Emma", "Ulysses"]',
      'a = find(shelf, "Emma")',
      'b = find(shelf, "Hamlet")',
      "print(a, b)",
    ),
    expected: "Watch what find gives back each time.",
  },
  {
    id: "drill-running-max",
    title: "Hottest day",
    blurb: "Two variables updated in one loop.",
    concepts: ["state", "control-flow"],
    code: lines(
      "temps = [12, 17, 9, 21, 21, 14]",
      "best = temps[0]",
      "streak = 0",
      "for t in temps:",
      "    if t > best:",
      "        best = t",
      "        streak = 0",
      "    else:",
      "        streak += 1",
      "print(best, streak)",
    ),
    expected: "Watch best and streak on every pass.",
  },
  {
    id: "drill-fizz",
    title: "Fizz, even or number",
    blurb: "Which branch wins when two could.",
    concepts: ["control-flow"],
    code: lines(
      "for n in range(1, 7):",
      "    if n % 3 == 0:",
      '        print("Fizz")',
      "    elif n % 2 == 0:",
      '        print("even")',
      "    else:",
      "        print(n)",
    ),
    expected: "Watch which line runs after each if.",
  },
  {
    id: "drill-double-triple",
    title: "Double and triple",
    blurb: "One function prints, the other returns.",
    concepts: ["return-vs-print", "none-handling"],
    code: lines(
      "def double(x):",
      "    print(x * 2)",
      "",
      "def triple(x):",
      "    return x * 3",
      "",
      "a = double(4)",
      "b = triple(4)",
      "c = triple(b)",
      "print(a, b, c)",
    ),
    expected: "Watch what a, b and c hold.",
  },
  {
    id: "drill-collatz",
    title: "Down to one",
    blurb: "A loop that stops because n keeps changing.",
    concepts: ["infinite-loop", "control-flow", "state"],
    code: lines(
      "n = 10",
      "steps = 0",
      "while n != 1:",
      "    if n % 2 == 0:",
      "        n = n // 2",
      "    else:",
      "        n = 3 * n + 1",
      "    steps += 1",
      "print(steps)",
    ),
    expected: "Watch n each time round: is it heading for 1?",
  },
];

const ALL = [...EXAMPLES, ...DRILLS];

export const exampleById = (id: string) => ALL.find((e) => e.id === id);

/** What a program is for: a planted bug to find, a correct program to watch, or a short practice program. */
export type ExampleKind = "bug" | "watch" | "practice";

export function kindOf(ex: Example): ExampleKind {
  if (DRILLS.includes(ex)) return "practice";
  return ex.clean ? "watch" : "bug";
}

export function examplesFor(concept: Concept): Example[] {
  return EXAMPLES.filter((e) => e.concepts.includes(concept));
}

/** Practice programs for an idea: drills written for it first, then buggy examples that involve it. */
export function practiceFor(concept: Concept): Example[] {
  return [...DRILLS.filter((d) => d.concepts[0] === concept), ...DRILLS.filter((d) => d.concepts.slice(1).includes(concept)), ...examplesFor(concept)];
}
