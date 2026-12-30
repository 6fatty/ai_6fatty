// 畫面共用的小東西：做一個元素，和做一個按鈕。文字都當成純文字，不當成 HTML。

export function element(tag, className = "", ...children) {
  const made = document.createElement(tag);
  if (className) made.className = className;
  made.append(...children);
  return made;
}

// key 讓重畫以後找得到同一個按鈕，游標才留在原來的地方
export function button(text, key, press) {
  const made = element("button", "quiet", text);
  made.type = "button";
  made.dataset.key = key;
  made.addEventListener("click", press);
  return made;
}
