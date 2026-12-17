(() => {
  const root = document.documentElement;
  const main = document.querySelector('main');
  const list = main.querySelector('.project-list');
  const items = list.querySelector('#projects');
  let scheduledFrame = null;

  function measureBlockSize(element) {
    return Number.parseFloat(getComputedStyle(element).blockSize);
  }

  function measureMinimumListSize() {
    const row = items.firstElementChild;
    if (!row) {
      return 0;
    }
    const rowStyle = getComputedStyle(row);
    const checkbox = row.querySelector('input');
    const checkboxStyle = getComputedStyle(checkbox);
    const checkboxSize =
      measureBlockSize(checkbox) +
      Number.parseFloat(checkboxStyle.marginBlockStart) +
      Number.parseFloat(checkboxStyle.marginBlockEnd);
    // 一覧を独立スクロールにするには、少なくとも1行の操作領域を確保する。
    return (
      Math.max(Number.parseFloat(rowStyle.lineHeight), checkboxSize) +
      Number.parseFloat(rowStyle.paddingBlockStart) +
      Number.parseFloat(rowStyle.paddingBlockEnd) +
      Number.parseFloat(rowStyle.borderBlockStartWidth) +
      Number.parseFloat(rowStyle.borderBlockEndWidth)
    );
  }

  function updateLayout() {
    scheduledFrame = null;
    const mainSize = measureBlockSize(main);
    const listSize = measureBlockSize(list);
    const listStyle = getComputedStyle(list);
    const listBorderSize =
      Number.parseFloat(listStyle.borderBlockStartWidth) +
      Number.parseFloat(listStyle.borderBlockEndWidth);
    const contentSize = measureBlockSize(items);
    const controlsSize = mainSize - listSize;
    const preferredSize = controlsSize + listBorderSize + contentSize;
    // 現在の表示領域は要求寸法の上限ではない。寸法の座標系をそろえる。
    const scale = main.getBoundingClientRect().height / mainSize;
    const viewportSize = Math.min(root.clientHeight, window.visualViewport?.height ?? Infinity);
    const availableSize = viewportSize / scale;
    const minimumSize = controlsSize + listBorderSize + measureMinimumListSize();
    const useListScroll =
      contentSize > 0 && preferredSize > availableSize && minimumSize <= availableSize;

    // 要求寸法は端数を切り上げて維持し、ホストの整数化による伸縮の反復を防ぐ。
    const requestedSize = Math.ceil(preferredSize * scale) / scale;
    root.style.setProperty('--preferred-block-size', `${requestedSize}px`);
    if (useListScroll) {
      root.style.setProperty('--available-block-size', `${availableSize}px`);
    } else {
      root.style.removeProperty('--available-block-size');
    }
    root.toggleAttribute('data-list-scroll', useListScroll);
  }

  function scheduleLayout() {
    if (scheduledFrame === null) {
      scheduledFrame = requestAnimationFrame(updateLayout);
    }
  }

  // 伸縮する一覧枠ではなく、制約されない一覧内容と操作欄を監視する。
  const observer = new ResizeObserver(scheduleLayout);
  observer.observe(items, { box: 'border-box' });
  for (const element of main.children) {
    if (element !== list) {
      observer.observe(element, { box: 'border-box' });
    }
  }
  window.addEventListener('resize', scheduleLayout);
  window.visualViewport?.addEventListener('resize', scheduleLayout);
  updateLayout();
})();
