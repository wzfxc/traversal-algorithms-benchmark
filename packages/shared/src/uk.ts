/** Every Ukrainian string of the interface (also those served by the API), in one place. */
export const uk = {
  algorithms: {
    bfs: {
      description:
        'Пошук у ширину: обходить вершини в порядку кількості ребер від старту. Ваги ігнорує.',
      complexity: 'O(n + m)',
      guarantee: 'Шлях з найменшою кількістю ребер, але не найкоротший за вагою.',
    },
    dfs: {
      description: 'Пошук у глибину: іде однією гілкою, доки можливо, потім повертається назад.',
      complexity: 'O(n + m)',
      guarantee: 'Знаходить якийсь шлях, без жодної оцінки його якості.',
    },
    dijkstra: {
      description:
        'Алгоритм Дейкстри: розкриває вершини в порядку відстані від старту. Еталон для інших.',
      complexity: 'O((n + m) log n)',
      guarantee: 'Оптимальний шлях за невід’ємних ваг.',
    },
    greedy: {
      description:
        'Жадібний пошук: розкриває вершину, що здається найближчою до цілі, за самою евристикою.',
      complexity: 'O((n + m) log n)',
      guarantee: 'Швидкий, але без гарантії якості шляху.',
    },
    astar: {
      description: 'A*: поєднує пройдену відстань з оцінкою відстані, що лишилась.',
      complexity: 'O((n + m) log n)',
      guarantee: 'Оптимальний шлях з допустимою евристикою.',
    },
    wastar: {
      description: 'Зважений A*: евристика множиться на w > 1, щоб швидше рухатись до цілі.',
      complexity: 'O((n + m) log n)',
      guarantee: 'Не гірше ніж у w разів від оптимуму з допустимою евристикою.',
    },
  },
} as const;
