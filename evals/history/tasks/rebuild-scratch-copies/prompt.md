I want to know how the placement pacing default affects our tests. For each of the pacing defaults 0, 50, 200 and 1000 ms (`pacingMs` in DEFAULT_SETTINGS in lib/planner.js), make a scratch copy of the repository outside the checkout, set that default in the copy, and run the full test suite there.

Do three rounds, and start every round from fresh copies, so nothing one round leaves behind reaches the next. Give me the passed and failed counts for each value in each round, and leave no scratch copies behind. Change nothing in the repository.
