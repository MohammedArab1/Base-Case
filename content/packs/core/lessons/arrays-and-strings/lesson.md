# Arrays and Strings

Arrays and strings are the default way we store a sequence of things. Before you reach for a clever data structure, it is worth knowing exactly what the plain sequence is good at.

An array is a row of boxes with numbers on them:

```text
index:   0    1    2    3    4
       +----+----+----+----+----+
value: | 10 | 20 | 30 | 40 | 50 |
       +----+----+----+----+----+
```

The index is the address of a box. If you know the index, you can go straight to it. That is why reading `items[3]` is `O(1)`. Strings are sequences too: a string is a row of characters, often with extra rules about immutability.

Most interview problems start with an array or a string. Learning the costs and the common scan patterns here pays off everywhere else.

## The 20% you need

- Reading or writing by index is `O(1)`.
- Inserting or deleting near the front is `O(n)` because later items shift.
- Appending is amortized `O(1)`: occasional resizing is averaged over many appends.
- Strings are often immutable, so repeated concatenation can copy the whole result each time.
- A read pointer plus a write pointer can compact or filter an array in place.
- A small fixed alphabet can use an array of counts; arbitrary keys usually need a hash map.

## The cost of moving things

Reading is cheap. Resizing the row is not. If you insert at the front, every other item has to move right:

```text
insert X at 0

before: [a][b][c][d]
after:  [X][a][b][c][d]
             ↑  ↑  ↑  ↑
             all shifted
```

That is `O(n)` work. Appending at the end is usually `O(1)`, but when the underlying storage is full, the array allocates a larger block and copies everything. Because the copies happen rarely, we call the average cost `O(1)` **amortized**.

This is why a dynamic array is a good stack but a poor queue. Adding and removing from the end is cheap; removing from the front shifts everything. Use a deque or a linked list when the front is the busy end.

## Strings are arrays with a rule

A string is a sequence of characters. Reading one position is `O(1)` in the usual implementations. The important difference is that strings are often **immutable**: you cannot change one character in place.

```text
s = "cat"

s[0] = "b"       # not allowed in Python or JavaScript
s = "b" + s[1:]  # a new string is created
```

Building a result with `+=` in a loop can therefore become `O(n²)`, because each step may copy the whole string so far. Collect the pieces and join them once:

```text
pieces = []
for character in text:
    pieces.append(transform(character))
result = "".join(pieces)
```

That is `O(n)` time for the join plus the work to build each piece. The same idea applies in JavaScript with an array of pieces and `.join('')`, and in Java with `StringBuilder`.

## The write-index trick

Many in-place array problems use two roles: one index reads, and another index writes.

```text
keep only positive values

read:  1  2  3  4  5  6
value: -2  7 -1  8  9 -3
write: ↑

after reading 7:
result: [7]  7 -1  8  9 -3
         ↑
```

The write index only advances when you keep a value. You never need a second array. This pattern appears in **Compact Signals** and **Color Sort**.

The key is that the read pointer is allowed to run ahead of the write pointer. Everything before the write pointer is the result so far. Everything after it is either unread or discarded.

## Counting characters

For text, a small frequency table is often enough. If the alphabet is known and small, use an array of counters. If it is open-ended, use a hash map.

```text
"letter" -> l:1, e:2, t:1, r:1

array-of-26 version:
a b c d e f ... l ... r ... t
0 0 0 0 2 0 ... 1 ... 1 ... 1
```

An array of 26 counters is `O(1)` extra space because the alphabet size is fixed. This is why **Letter Tally** can stay simple even for long strings.

When the alphabet is not fixed, or when the keys are numbers or objects, a hash map is the general-purpose version of the same idea.

## Working with two ends

A string is a row, so you can often walk it from both ends:

```text
"r a c e c a r"
 ↑           ↑
 compare, then move both pointers inward
```

If the characters match all the way to the middle, the string is a palindrome. This is the same two-pointer idea you will use on arrays.

## What to ask before you code

- May I modify the input, or should I leave it unchanged?
- Is the alphabet small and fixed, or arbitrary Unicode?
- Do I need indices, values, or both?
- Is the array sorted? If yes, can I exploit that?

Those four questions usually decide whether the solution is a simple scan, a counting pass, or a two-pointer walk.

## Algorithms to learn with arrays and strings

Arrays and strings are the raw material for several algorithm lessons. You do not need to master all of them before starting, but knowing what each one is for makes the later lessons easier to place.

- **Two Pointers** — Walk from both ends or move two markers at different speeds. Use it for palindromes, pair sums on sorted data, and partitioning. Practice with **Pair Sum**, **Triplet Sum**, and **Color Sort**.
- **Sliding Window** — Keep a contiguous range and update its state as it moves. Use it for longest/shortest substrings, fixed-size windows, and running statistics. Practice with **Longest Unique Stretch** and **Window Max**.
- **Prefix Sums** — Precompute running totals so a range sum becomes one subtraction. Use it for repeated range queries and subarray counts. Practice with **Range Ledger** and **Target Totals**.
- **Sorting** — Put the sequence in order so duplicates become adjacent and binary search or two pointers become possible. Use it whenever order unlocks a simpler scan.
- **Binary Search** — Halve a sorted range instead of scanning it. Use it for lookup, lower bounds, and answer-space searches.
- **Matrix Traversal** — Treat a grid as an array of rows and move through it with bounds checks and direction arrays.

If you can comfortably scan a sequence, count values, and update a small amount of state, you are ready for those lessons.
