/**
 * Phase 1.6 — 浏览器端表单元素感知脚本
 *
 * 双路径扫描:
 *   Path A: 控件中心 — 遍历 input/textarea/select/button/role=*
 *   Path B: FormItem 中心 — 遍历 .el-form-item/.ant-form-item/.form-item 等容器
 *
 * 新增:
 *   - FormItem 容器发现（含无控件容器）
 *   - 遗漏字段检测
 *   - controlHint 推断（text/select/combobox/date_picker/...）
 *   - 重复 group 模式检测
 *
 * 此文件作为纯字符串注入 page.evaluate()，不经过 esbuild 转换。
 */
(function () {
  "use strict";

  // ═══════════════════════════════════════════
  //  工具函数
  // ═══════════════════════════════════════════

  function getXPath(el) {
    if (el.id) return '//*[@id="' + el.id + '"]';
    var parts = [];
    var current = el;
    while (current && current.nodeType === 1) {
      var tag = current.nodeName.toLowerCase();
      var index = 1;
      var sibling = current.previousElementSibling;
      while (sibling) {
        if (sibling.nodeName === current.nodeName) index++;
        sibling = sibling.previousElementSibling;
      }
      parts.unshift(tag + "[" + index + "]");
      current = current.parentElement;
    }
    return "/" + parts.join("/");
  }

  function buildCSS(tag, id, name, placeholder) {
    if (id) return tag + "#" + CSS.escape(id);
    if (name) return tag + '[name="' + CSS.escape(name) + '"]';
    if (placeholder) return tag + '[placeholder="' + CSS.escape(placeholder) + '"]';
    return tag;
  }

  function normalizeText(str) {
    if (!str) return null;
    return str.replace(/\s+/g, " ").trim() || null;
  }

  function isVisible(el) {
    try {
      var style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      var rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  // ═══════════════════════════════════════════
  //  Label 推断引擎
  // ═══════════════════════════════════════════

  function findBestLabel(el) {
    var id = el.getAttribute("id");

    // 1. label[for]
    if (id) {
      try {
        var forLabel = document.querySelector('label[for="' + CSS.escape(id) + '"]');
        if (forLabel) {
          var t = normalizeText(forLabel.textContent);
          if (t) return t;
        }
      } catch (_) {}
    }

    // 2. 祖先 label
    var ancestorLabel = el.closest("label");
    if (ancestorLabel) {
      var t = normalizeText(ancestorLabel.textContent);
      if (t) return t;
    }

    // 3. aria-labelledby
    var labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      var ids = labelledBy.split(/\s+/);
      var parts = [];
      for (var i = 0; i < ids.length; i++) {
        var labelEl = document.getElementById(ids[i]);
        if (labelEl) {
          var t = normalizeText(labelEl.textContent);
          if (t) parts.push(t);
        }
      }
      if (parts.length > 0) return parts.join(" ");
    }

    // 4. aria-label
    var ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel) {
      var t = normalizeText(ariaLabel);
      if (t) return t;
    }

    // 5. 前一个兄弟 label
    var prev = el.previousElementSibling;
    if (prev && prev.tagName === "LABEL") {
      var t = normalizeText(prev.textContent);
      if (t) return t;
    }

    // 6. UI 框架 label
    var fwLabel = findFrameworkLabel(el);
    if (fwLabel) return fwLabel;

    // 7. title
    var title = el.getAttribute("title");
    if (title) return normalizeText(title);

    return null;
  }

  /**
   * Find the question that owns a native radio group even when the site does
   * not use a known FormItem class. React Aria pages often expose only “是/否”
   * on each input while the real question is a sibling several levels above.
   */
  function findRadioGroupQuestion(el) {
    if (!el || el.type !== "radio") return null;
    var groupName = el.getAttribute("name");
    if (!groupName) return null;
    var current = el.parentElement;
    for (var depth = 0; depth < 9 && current; depth++) {
      var radios = current.querySelectorAll('input[type="radio"]');
      var sameGroupCount = 0;
      for (var ri = 0; ri < radios.length; ri++) {
        if (radios[ri].getAttribute("name") === groupName) sameGroupCount++;
      }
      if (sameGroupCount >= 2) {
        var clone = current.cloneNode(true);
        var optionLabels = clone.querySelectorAll("label");
        for (var li = optionLabels.length - 1; li >= 0; li--) {
          if (optionLabels[li].querySelector('input[type="radio"]')) optionLabels[li].remove();
        }
        var remainingControls = clone.querySelectorAll("input, select, textarea, button");
        for (var ci = remainingControls.length - 1; ci >= 0; ci--) remainingControls[ci].remove();
        var question = normalizeText(clone.textContent);
        if (question && question.length > 1 && question.length <= 180 && !/^(是|否|是否)+$/u.test(question)) {
          return question;
        }
      }
      current = current.parentElement;
    }
    return null;
  }

  function findFrameworkLabel(el) {
    var current = el.parentElement;
    for (var depth = 0; depth < 8 && current; depth++) {
      var cls = (current.className || "").toString();

      // Element Plus
      if (cls.indexOf("el-form-item") !== -1) {
        var elLabel = current.querySelector(".el-form-item__label");
        if (elLabel) return normalizeText(elLabel.textContent);
      }

      // Ant Design
      if (cls.indexOf("ant-form-item") !== -1 || cls.indexOf("ant-row") !== -1) {
        var antLabel = current.querySelector(".ant-form-item-label");
        if (antLabel) return normalizeText(antLabel.textContent);
      }

      // Arco Design
      if (cls.indexOf("arco-form-item") !== -1) {
        var arcoLabel = current.querySelector(".arco-form-item-label");
        if (arcoLabel) return normalizeText(arcoLabel.textContent);
      }

      // 通用
      if (/\b(form-item|form-group|form-row|field-item|field-row)\b/.test(cls)) {
        var genericLabel = current.querySelector("label, .label, [class*='label']");
        if (genericLabel) {
          var t = normalizeText(genericLabel.textContent);
          if (t && t.length < 100) return t;
        }
      }

      current = current.parentElement;
    }
    return null;
  }

  function getNearbyText(el) {
    var parent = el.parentElement;
    if (!parent) return null;
    var texts = [];
    for (var i = 0; i < parent.childNodes.length; i++) {
      var node = parent.childNodes[i];
      if (node.nodeType === 3) {
        var t = normalizeText(node.textContent);
        if (t) texts.push(t);
      }
    }
    return texts.length > 0 ? texts.join(" ").substring(0, 200) : null;
  }

  // ═══════════════════════════════════════════
  //  controlHint 推断
  // ═══════════════════════════════════════════

  /**
   * 从元素特征推断实际控件类型
   *
   * 不依赖 type 属性，综合 readonly/placeholder/class/aria/事件 判断
   */
  function inferControlHint(el, tagName, type) {
    var cls = (el.className || "").toString();
    var placeholder = (el.getAttribute("placeholder") || "").toLowerCase();
    var readonly = !!el.readOnly;
    var ariaHaspopup = el.getAttribute("aria-haspopup");
    var role = el.getAttribute("role");

    // Native date must win over generic input/content heuristics.
    if (tagName === "input" && type === "date") return "date_picker";
    if (tagName === "input" && type === "month") return "month_picker";

    // ── rich text editor ─────────────────
    if (
      el.getAttribute("contenteditable") === "true" ||
      /\b(ql-editor|w-e-text|DraftEditor-editorContainer)\b/.test(cls)
    ) return "rich_text";

    // ── select ──────────────────────────
    if (tagName === "select") return "select";

    // ── textarea ────────────────────────
    if (tagName === "textarea") return "textarea";

    // ── radio ───────────────────────────
    if (type === "radio") return "radio";

    // ── checkbox ────────────────────────
    if (type === "checkbox") return "checkbox";

    // ── combobox / select 伪装成 input ──
    if (role === "combobox" || role === "listbox") return "combobox";
    if (ariaHaspopup === "listbox") return "combobox";

    // Element Plus select → combobox
    if (/\b(el-select|el-autocomplete)\b/.test(cls)) return "combobox";
    // Ant Design select
    if (/\b(ant-select|ant-cascader)\b/.test(cls)) return "combobox";
    // Arco select
    if (/\b(arco-select|arco-cascader)\b/.test(cls)) return "combobox";

    // ── date / month / year picker ──────
    // readonly + "选择" placeholder → date picker
    if (readonly && placeholder.indexOf("选择") !== -1) {
      if (placeholder.indexOf("日期") !== -1 || placeholder.indexOf("出生") !== -1) return "date_picker";
      if (placeholder.indexOf("时间") !== -1 && (placeholder.indexOf("开始") !== -1 || placeholder.indexOf("结束") !== -1)) return "month_picker";
      if (placeholder.indexOf("时间") !== -1) return "date_picker";
      if (placeholder.indexOf("毕业") !== -1) return "month_picker";
      return "date_picker";
    }

    // 常见日期选择器 class
    if (/\b(el-date-picker|el-date-editor|el-month-picker|el-year-picker)\b/.test(cls)) {
      if (/\bmonth\b/.test(cls)) return "month_picker";
      if (/\byear\b/.test(cls)) return "year_picker";
      return "date_picker";
    }
    if (/\b(ant-picker|ant-calendar-picker)\b/.test(cls)) {
      if (/\bmonth\b/.test(cls)) return "month_picker";
      return "date_picker";
    }
    if (/\b(arco-picker|arco-date-picker)\b/.test(cls)) return "date_picker";

    // readonly + input: 通常是 date picker 或 combobox
    if (readonly && type === "text") {
      if (placeholder.indexOf("选择") !== -1) return "date_picker";
      // 无法确定，标记为 unknown
      return "unknown";
    }

    // ── dropdown / 自定义选择 ────────────
    // placeholder 含 "请选择" → 很可能是 select/combobox
    if (placeholder && placeholder.indexOf("选择") !== -1) {
      // text input with "请选择" → combobox or dropdown
      if (/\bselect\b/i.test(cls)) return "combobox";
      return "dropdown";
    }

    // ── text / default ──────────────────
    if (type === "email") return "text";
    if (type === "tel") return "text";
    if (type === "number") return "text";
    if (type === "url") return "text";
    if (type === "password") return "text";
    if (type === "search") return "text";
    if (type === "file") return "text";

    return "text";
  }

  // ═══════════════════════════════════════════
  //  字段类型判定
  // ═══════════════════════════════════════════

  function isFormFieldType(type) {
    var fieldTypes = [
      "text", "password", "email", "tel", "url", "number",
      "date", "month", "week", "time", "datetime-local",
      "search", "radio", "checkbox", "file",
    ];
    return fieldTypes.indexOf(type) !== -1;
  }

  // ═══════════════════════════════════════════
  //  Path A: 控件中心扫描
  // ═══════════════════════════════════════════

  var formFields = [];
  var buttons = [];
  var seenSelectors = {};

  function scanControls() {
    var rawElements = document.querySelectorAll(
      "input, textarea, select, [contenteditable='true'], .ql-editor, .w-e-text"
    );

    for (var i = 0; i < rawElements.length; i++) {
      var el = rawElements[i];
      var tagName = el.tagName.toLowerCase();

      if (tagName === "input" && el.type === "hidden") continue;
      var isNativeChoice = tagName === "input" && (el.type === "radio" || el.type === "checkbox");
      var visibleChoiceWrapper = isNativeChoice && el.closest("label") && isVisible(el.closest("label"));
      if (!isVisible(el) && !visibleChoiceWrapper) continue;

      var elId = el.getAttribute("id");
      var elName = el.getAttribute("name");
      var elPlaceholder = el.getAttribute("placeholder");
      var cssSel = buildCSS(tagName, elId, elName, elPlaceholder);
      var exactXPath = getXPath(el);

      // A CSS selector built from a placeholder is intentionally broad. Using
      // it as a deduplication key deleted the same field from every repeated
      // resume row after the first one (project name/role/description, etc.).
      // DOM XPath identifies the concrete control while still allowing the
      // broad CSS selector to remain a locator fallback.
      var controlIdentity = tagName + "|" + exactXPath;
      if (seenSelectors[controlIdentity]) continue;
      seenSelectors[controlIdentity] = true;

      var type = null;
      var value = null;
      var options = null;
      var isButton = false;

      if (tagName === "input") {
        type = el.type || "text";
        value = el.value || null;
        if (["submit", "reset", "button", "image"].indexOf(type) !== -1) isButton = true;
      } else if (tagName === "textarea") {
        type = "textarea";
        value = el.value || null;
      } else if (tagName === "select") {
        type = "select";
        value = el.value || null;
        options = [];
        for (var o = 0; o < el.options.length; o++) {
          options.push({ value: el.options[o].value || null, text: (el.options[o].text || "").trim() });
        }
      } else {
        type = "rich_text";
        value = el.textContent || null;
      }

      var label = findBestLabel(el);
      var controlHint = inferControlHint(el, tagName, type);
      var radioQuestion = type === "radio" ? findRadioGroupQuestion(el) : null;

      var fieldData = {
        tag: tagName,
        type: type,
        value: value,
        label: label,
        placeholder: elPlaceholder,
        name: elName,
        id: elId,
        ariaLabel: el.getAttribute("aria-label"),
        role: el.getAttribute("role") || ((tagName === "textarea" || type === "rich_text") ? "textbox" : null),
        required: el.hasAttribute("required") || el.getAttribute("aria-required") === "true",
        visible: true,
        disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true",
          readonly: !!el.readOnly || el.getAttribute("aria-readonly") === "true",
        nearbyText: (!label) ? getNearbyText(el) : null,
        options: options,
        controlHint: controlHint,
        locator: {
          id: elId,
          name: elName,
          testId: el.getAttribute("data-testid") || el.getAttribute("data-test-id"),
          ariaLabel: el.getAttribute("aria-label"),
          placeholder: elPlaceholder,
          label: label,
          css: cssSel,
          xpath: exactXPath,
        },
        formItem: radioQuestion ? {
          label: radioQuestion,
          required: el.hasAttribute("required") || el.getAttribute("aria-required") === "true",
          containerClass: null,
          controlDetected: true,
          rawControlInfo: "native radio group",
        } : null,
      };

      if (isButton) {
        buttons.push(fieldData);
      } else {
        formFields.push(fieldData);
      }
    }

    // ── button 元素 ──────────────────────
    var buttonElements = document.querySelectorAll("button");
    for (var j = 0; j < buttonElements.length; j++) {
      var btn = buttonElements[j];
      if (!isVisible(btn)) continue;
      var btnId = btn.getAttribute("id");
      var btnName = btn.getAttribute("name");
      var btnCSS = buildCSS("button", btnId, btnName, btn.getAttribute("placeholder"));
      var btnXPath = getXPath(btn);
      var buttonIdentity = "button|" + btnXPath;
      if (seenSelectors[buttonIdentity]) continue;
      seenSelectors[buttonIdentity] = true;

      var buttonText = normalizeText(btn.textContent) || findBestLabel(btn);
      var buttonAria = btn.getAttribute("aria-label");
      var looksLikeChoice = /^(请)?选择/.test(buttonText || "") || /^(请)?选择/.test(buttonAria || "");
      var hasStandardComboRole = btn.getAttribute("role") === "combobox" || btn.getAttribute("aria-haspopup") === "listbox";
      var buttonData = {
        tag: "button",
        type: looksLikeChoice ? "combobox" : (btn.type || "button"),
        label: buttonText,
        placeholder: null,
        name: btnName,
        id: btnId,
        ariaLabel: buttonAria,
        role: looksLikeChoice ? "combobox" : (btn.getAttribute("role") || "button"),
        required: false,
        visible: true,
        disabled: !!btn.disabled,
        readonly: false,
        nearbyText: null,
        options: null,
        controlHint: looksLikeChoice ? "combobox" : "unknown",
        locator: {
          id: btnId, name: btnName,
          testId: btn.getAttribute("data-testid") || btn.getAttribute("data-test-id"),
          ariaLabel: buttonAria,
          placeholder: null,
          label: buttonText,
          css: btnCSS, xpath: btnXPath,
        },
        formItem: null,
      };
      if (looksLikeChoice && !hasStandardComboRole) formFields.push(buttonData);
      else buttons.push(buttonData);
    }

    // ── role=combobox / listbox ──────────
    var comboSelectors = [
      '[role="combobox"]', '[role="listbox"]',
      '[aria-haspopup="listbox"]',
    ];
    for (var k = 0; k < comboSelectors.length; k++) {
      var comboEls;
      try { comboEls = document.querySelectorAll(comboSelectors[k]); } catch (_) { continue; }
      for (var c = 0; c < comboEls.length; c++) {
        var combo = comboEls[c];
        if (!isVisible(combo)) continue;
        var hasNative = combo.querySelector("input, select, textarea");
        if (hasNative) continue;
        var cmbId = combo.getAttribute("id");
        var cmbCSS = cmbId ? "#" + CSS.escape(cmbId) : getXPath(combo);
        if (seenSelectors[cmbCSS]) continue;
        seenSelectors[cmbCSS] = true;

        formFields.push({
          tag: combo.tagName.toLowerCase(),
          type: "combobox",
          label: findBestLabel(combo),
          placeholder: combo.getAttribute("placeholder") || combo.getAttribute("aria-placeholder"),
          name: combo.getAttribute("name"),
          id: cmbId,
          ariaLabel: combo.getAttribute("aria-label"),
          role: combo.getAttribute("role") || "combobox",
          required: combo.getAttribute("aria-required") === "true",
          visible: true,
          disabled: combo.getAttribute("aria-disabled") === "true",
          readonly: combo.getAttribute("aria-readonly") === "true",
          nearbyText: getNearbyText(combo),
          options: null,
          controlHint: "combobox",
          locator: {
            id: cmbId, name: combo.getAttribute("name"),
            testId: combo.getAttribute("data-testid"),
            ariaLabel: combo.getAttribute("aria-label"),
            placeholder: combo.getAttribute("placeholder"),
            label: findBestLabel(combo),
            css: cmbCSS, xpath: getXPath(combo),
          },
          formItem: null,
        });
      }
    }

    // React Aria DateField exposes three spinbutton segments plus one native
    // date input. Associate the otherwise unlabelled native input with the
    // nearby graduation-time segments so the planner can use education.end.
    for (var dateIndex = 0; dateIndex < formFields.length; dateIndex++) {
      var dateField = formFields[dateIndex];
      if (dateField.tag !== "input" || dateField.type !== "date" || dateField.label) continue;
      var previousLabels = formFields.slice(Math.max(0, dateIndex - 3), dateIndex)
        .map(function (field) { return field.label || field.ariaLabel || ""; })
        .join(" ");
      if (previousLabels.indexOf("毕业时间") !== -1) {
        dateField.label = "请选择毕业时间";
        dateField.controlHint = "date_picker";
      }
    }
  }

  // ═══════════════════════════════════════════
  //  Path B: FormItem 中心扫描
  // ═══════════════════════════════════════════

  /**
   * FormItem 容器匹配模式
   *
   * 这些 class 模式覆盖:
   *   - Element Plus (.el-form-item)
   *   - Ant Design (.ant-form-item, .ant-row)
   *   - Arco Design (.arco-form-item)
   *   - Bootstrap / 通用 (.form-item, .form-group)
   *   - hotjob 自定义 (.item-box, .resume-* 等)
   *
   * 最宽泛的 pattern 放在后面作为兜底。
   */
  var FORM_ITEM_PATTERNS = [
    // 框架特定
    ".el-form-item",
    ".ant-form-item",
    ".arco-form-item",
    // 通用
    ".form-item",
    ".form-group",
    ".form-row",
    ".field-item",
    ".field-row",
    // 语义化
    '[class*="form-item"]',
    '[class*="form_item"]',
    '[class*="field-item"]',
    '[class*="field_item"]',
    '[class*="form-row"]',
    '[class*="form_group"]',
    // ww-form-item (微网/wecruit 系统)
    '.ww-form-item',
    '[class*="ww-form"]',
    // 简历操作页面常见容器
    '[class*="item-box"]',
    '.resume-item',
    '[class*="resume-item"]',
  ];

  var formItemContainers = []; // 所有发现的 FormItem 容器
  var containersWithControl = {}; // 已有控件的容器 → 对应的 FieldCandidate index
  var missingFields = [];

  function scanFormItems() {
    var seenContainers = {};

    for (var p = 0; p < FORM_ITEM_PATTERNS.length; p++) {
      var containers;
      try {
        containers = document.querySelectorAll(FORM_ITEM_PATTERNS[p]);
      } catch (_) {
        continue;
      }

      for (var c = 0; c < containers.length; c++) {
        var container = containers[c];
        if (!isVisible(container)) continue;

        var containerXPath = getXPath(container);
        if (seenContainers[containerXPath]) continue;
        seenContainers[containerXPath] = true;

        // 提取 label
        var label = extractFormItemLabel(container);

        // 跳过无 label 且无可识别内容的容器（可能是纯布局）
        if (!label) {
          // 仍检查是否有输入控件
          var hasCtrl = container.querySelector("input, textarea, select, [role='combobox'], [role='listbox']");
          if (!hasCtrl) continue; // 跳过空容器
        }

        // 检查 required
        var required = isFormItemRequired(container);
        var containerClass = (container.className || "").toString();

        // 检查容器内是否有已识别的控件
        var innerControl = findInnerControl(container);
        var controlDetected = !!innerControl;

        var rawControlInfo = null;
        if (innerControl) {
          rawControlInfo = "tag=" + innerControl.tagName.toLowerCase();
          if (innerControl.type) rawControlInfo += ", type=" + innerControl.type;
          if (innerControl.placeholder) rawControlInfo += ", placeholder=" + innerControl.placeholder;
        } else {
          // 无标准控件，但可能有自定义组件
          rawControlInfo = describeCustomControl(container);
        }

        formItemContainers.push({
          label: label,
          required: required,
          containerClass: containerClass,
          controlDetected: controlDetected,
          rawControlInfo: rawControlInfo,
          containerTag: container.tagName.toLowerCase(),
          containerXPath: containerXPath,
          innerHTML: container.innerHTML.substring(0, 500),
        });

        if (controlDetected) {
          containersWithControl[containerXPath] = true;
        }
      }
    }
  }

  /**
   * 从 FormItem 容器中提取 label 文本
   */
  function extractFormItemLabel(container) {
    var cls = (container.className || "").toString();

    // Element Plus
    if (cls.indexOf("el-form-item") !== -1) {
      var elLabel = container.querySelector(".el-form-item__label");
      if (elLabel) return normalizeText(elLabel.textContent);
    }

    // Ant Design
    if (cls.indexOf("ant-form-item") !== -1) {
      var antLabel = container.querySelector(".ant-form-item-label");
      if (antLabel) return normalizeText(antLabel.textContent);
    }

    // Arco
    if (cls.indexOf("arco-form-item") !== -1) {
      var arcoLabel = container.querySelector(".arco-form-item-label");
      if (arcoLabel) return normalizeText(arcoLabel.textContent);
    }

    // 通用: 查找 label 元素
    var labelEl = container.querySelector("label");
    if (labelEl) {
      // 确保 label 不是 checkbox/radio 的 label（即 label 不包裹 input）
      if (!labelEl.querySelector("input[type='radio'], input[type='checkbox']")) {
        return normalizeText(labelEl.textContent);
      }
    }

    // 查找 class 含 "label" 或 "title" 的元素
    var labelClassEl = container.querySelector(
      '[class*="label"]:not([class*="label-"]), ' +
      '[class*="title"]:not([class*="title-"])'
    );
    if (labelClassEl) {
      var t = normalizeText(labelClassEl.textContent);
      if (t && t.length < 100) return t;
    }

    // 查找 form-item 容器内第一个纯文本子元素
    for (var i = 0; i < container.children.length; i++) {
      var child = container.children[i];
      var childCls = (child.className || "").toString();
      // 跳过纯控件容器
      if (/\b(control|input|picker|select|wrapper)\b/i.test(childCls)) continue;
      var childText = normalizeText(child.textContent);
      if (childText && childText.length < 50) return childText;
    }

    return null;
  }

  /**
   * 检测 FormItem 是否标记为必填
   */
  function isFormItemRequired(container) {
    if (container.hasAttribute("required")) return true;
    if (container.getAttribute("aria-required") === "true") return true;
    var cls = (container.className || "").toString();
    if (/\b(is-required|isRequired|required|has-required)\b/.test(cls)) return true;
    // 检查内部是否有 "*" 标记
    var requiredMark = container.querySelector(
      '.required, .is-required, [class*="required"], ' +
      '.el-form-item__label .el-icon-required, ' +
      '.ant-form-item-required'
    );
    if (requiredMark) return true;
    return false;
  }

  /**
   * 在容器内查找已识别的标准控件
   */
  function findInnerControl(container) {
    return container.querySelector(
      "input:not([type='hidden']), textarea, select, " +
      "[role='combobox'], [role='listbox']"
    );
  }

  /**
   * 描述自定义控件（无原生 input/select/textarea 时）
   */
  function describeCustomControl(container) {
    var parts = [];

    // 检查可点击的下拉/选择器
    var clickable = container.querySelector(
      '[class*="select"], [class*="picker"], [class*="dropdown"], ' +
      '[class*="cascader"], [class*="combobox"], ' +
      '.el-select, .ant-select, .arco-select, ' +
      '.el-date-picker, .ant-picker, .arco-picker'
    );
    if (clickable) {
      parts.push("custom-component: " + (clickable.className || "").toString().substring(0, 80));
    }

    // 检查 radio/checkbox 组
    var radios = container.querySelectorAll("input[type='radio']");
    if (radios.length > 0) parts.push("radio-group: " + radios.length + " options");

    var checkboxes = container.querySelectorAll("input[type='checkbox']");
    if (checkboxes.length > 0) parts.push("checkbox-group: " + checkboxes.length + " options");

    // 检查只读 span（日期展示等）
    var spans = container.querySelectorAll("span:not(:empty)");
    if (spans.length > 0 && parts.length === 0) {
      for (var i = 0; i < Math.min(3, spans.length); i++) {
        var st = normalizeText(spans[i].textContent);
        if (st && st.length < 30) parts.push("span-text: " + st);
      }
    }

    return parts.length > 0 ? parts.join("; ") : "no-recognized-control";
  }

  // ═══════════════════════════════════════════
  //  执行扫描
  // ═══════════════════════════════════════════

  scanControls();
  scanFormItems();

  // Attach the nearest FormItem question to every discovered control. Radio
  // labels are commonly only “是/否”; without the parent question there is no
  // safe way to distinguish a conflict-of-interest declaration from any other
  // yes/no field on the page.
  var formItemSelector = FORM_ITEM_PATTERNS.join(", ");
  for (var ai = 0; ai < formFields.length; ai++) {
    var attachedField = formFields[ai];
    try {
      var attachedElement = document.evaluate(
        attachedField.locator.xpath, document, null,
        XPathResult.FIRST_ORDERED_NODE_TYPE, null
      ).singleNodeValue;
      var attachedContainer = attachedElement && attachedElement.closest
        ? attachedElement.closest(formItemSelector)
        : null;
      if (!attachedContainer) continue;
      attachedField.formItem = {
        label: extractFormItemLabel(attachedContainer),
        required: isFormItemRequired(attachedContainer),
        containerClass: (attachedContainer.className || "").toString(),
        controlDetected: true,
        rawControlInfo: "tag=" + attachedElement.tagName.toLowerCase() +
          (attachedElement.type ? ", type=" + attachedElement.type : ""),
      };
    } catch (_) {
      attachedField.formItem = null;
    }
  }

  // ═══════════════════════════════════════════
  //  生成遗漏字段报告
  // ═══════════════════════════════════════════

  for (var fi = 0; fi < formItemContainers.length; fi++) {
    var fic = formItemContainers[fi];
    if (!fic.controlDetected) {
      missingFields.push({
        label: fic.label,
        containerTag: fic.containerTag,
        containerClass: fic.containerClass,
        containerXPath: fic.containerXPath,
        innerHTML: fic.innerHTML,
      });
    }
  }

  // ═══════════════════════════════════════════
  //  给已识别的 FieldCandidate 标注所属 FormItem
  // ═══════════════════════════════════════════
  // 这里不要求 100% 匹配 — 控制中心扫描的字段可能不在 FormItem 容器内

  // ═══════════════════════════════════════════
  //  Section Context 检测
  // ═══════════════════════════════════════════

  /**
   * 从元素向上查找 section/card/panel 标题
   */
  function findSectionTitle(el) {
    if (!el) return null;
    var current = el;
    var titles = [];

    for (var d = 0; d < 12 && current; d++) {
      var cls = (current.className || "").toString();
      var tag = current.tagName ? current.tagName.toLowerCase() : "";

      // 匹配常见 section 容器
      if (/\b(section|card|panel|collapse|block|module)\b/i.test(cls) ||
          /\bform-section\b/i.test(cls) ||
          /\b(el-card|el-collapse-item)\b/i.test(cls) ||
          /\b(ant-card|ant-collapse-panel)\b/i.test(cls) ||
          /\b(arco-card|arco-collapse-item)\b/i.test(cls) ||
          /\b(resume-section|resume_block|resumeBlock)\b/i.test(cls) ||
          /\b(form_block|formBlock|info-section|info_block)\b/i.test(cls)) {

        var titleEl = current.querySelector(
          '.section-title, .card-title, .card-header, .panel-title, ' +
          '.panel-heading, .collapse-header, .block-title, .module-title, ' +
          '.el-card__header, .ant-card-head-title, .arco-card-header-title, ' +
          '.el-collapse-item__header, .ant-collapse-header, ' +
          'h1, h2, h3, h4, h5, h6, ' +
          '[class*="title"], [class*="header"], [class*="heading"]'
        );

        if (titleEl) {
          var t = normalizeText(titleEl.textContent);
          if (t && t.length < 100) {
            var found = false;
            for (var s = 0; s < titles.length; s++) {
              if (titles[s] === t) { found = true; break; }
            }
            if (!found) titles.push(t);
          }
        }
      }

      // heading 元素直接用
      if (/^h[1-6]$/.test(tag)) {
        var ht = normalizeText(current.textContent);
        if (ht && ht.length < 100) {
          var hfound = false;
          for (var hs = 0; hs < titles.length; hs++) {
            if (titles[hs] === ht) { hfound = true; break; }
          }
          if (!hfound) titles.push(ht);
        }
      }

      // 检测分隔线/block-bar 等区域分割标记
      if (/\b(block-bar|block-title|section-bar|section-header|group-title|form-title)\b/i.test(cls)) {
        var bt = normalizeText(current.textContent);
        if (bt && bt.length < 100) {
          var bfound = false;
          for (var bs = 0; bs < titles.length; bs++) {
            if (titles[bs] === bt) { bfound = true; break; }
          }
          if (!bfound) titles.push(bt);
        }
      }

      current = current.parentElement;
    }

    // 返回最内层（最接近字段）的 section 标题
    return titles.length > 0 ? titles[titles.length - 1] : null;
  }

  // 标注每个 formField 的 section
  for (var fi = 0; fi < formFields.length; fi++) {
    var f = formFields[fi];
    try {
      var xpath = f.locator.xpath;
      if (xpath) {
        var el = document.evaluate(
          xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null
        ).singleNodeValue;
        f.sectionTitle = findSectionTitle(el);
      }
    } catch (_) {
      f.sectionTitle = null;
    }
    if (!f.sectionTitle) f.sectionTitle = null;
  }

  // 标注 button 的 section
  for (var bi = 0; bi < buttons.length; bi++) {
    buttons[bi].sectionTitle = null; // buttons 暂不需要 section
  }

  // ═══════════════════════════════════════════
  //  返回结果
  // ═══════════════════════════════════════════

  return {
    url: window.location.href,
    title: document.title,
    formFields: formFields,
    buttons: buttons,
    formItemContainers: formItemContainers,
    missingFields: missingFields,
    totalFormItemCount: formItemContainers.length,
    timestamp: new Date().toISOString(),
  };
})();
