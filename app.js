"use strict";

(() => {
  const form = document.querySelector("#search-form");
  const input = document.querySelector("#search-input");
  const showAll = document.querySelector("#show-all");
  const heading = document.querySelector("#catalog-title");
  const status = document.querySelector("#status");
  const list = document.querySelector("#book-list");
  const authForm = document.querySelector("#auth-form");
  const authFields = document.querySelector("#auth-fields");
  const authEmail = document.querySelector("#auth-email");
  const authPassword = document.querySelector("#auth-password");
  const authUser = document.querySelector("#auth-user");
  const authStatus = document.querySelector("#auth-status");
  const logoutButton = document.querySelector("#logout-button");
  const purchaseStatus = document.querySelector("#purchase-status");
  const ordersStatus = document.querySelector("#orders-status");
  const ordersList = document.querySelector("#orders-list");
  const refreshOrders = document.querySelector("#refresh-orders");
  const won = new Intl.NumberFormat("ko-KR", {
    style: "currency", currency: "KRW", maximumFractionDigits: 0,
  });
  let client;
  let latestRequest = 0;
  let authReady = false;
  let authBusy = false;
  let currentSession = null;
  let memberVersion = 0;
  let ordersRequest = 0;
  let ordersBusy = false;
  let purchaseBusy = false;

  function messageAt(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle("error", isError);
  }

  function clearOrders() {
    ++ordersRequest;
    ordersBusy = false;
    ordersList.replaceChildren();
    ordersList.setAttribute("aria-busy", "false");
  }

  function updateSession(session) {
    if (currentSession?.user?.id !== session?.user?.id) {
      ++memberVersion;
      clearOrders();
      messageAt(purchaseStatus, "");
      messageAt(ordersStatus, session?.user ? "주문을 불러오는 중입니다…" : "로그인하면 내 주문을 볼 수 있습니다.");
      // Auth 콜백이 끝난 뒤 조회하여 SDK 내부 인증 잠금을 피합니다.
      const version = memberVersion;
      setTimeout(() => {
        if (version === memberVersion && currentSession?.user && !authBusy) void loadOrders();
      }, 0);
    }
    currentSession = session;
  }

  function sameMember(version, userId) {
    return version === memberVersion && currentSession?.user?.id === userId;
  }

  function updatePurchaseButtons() {
    list.querySelectorAll(".purchase-button").forEach((button) => {
      button.disabled = purchaseBusy || authBusy || !authReady;
    });
    refreshOrders.disabled = !currentSession?.user || authBusy || ordersBusy;
  }

  function renderOrders(orders) {
    const fragment = document.createDocumentFragment();
    for (const order of orders) {
      const card = document.createElement("article");
      card.className = "order-card";
      const title = document.createElement("h3");
      title.textContent = order.book_title;
      const details = document.createElement("p");
      details.textContent = `수량 ${order.quantity}권 · 단가 ${won.format(order.unit_price)} · 합계 ${won.format(order.unit_price * order.quantity)}`;
      const date = document.createElement("time");
      date.dateTime = order.created_at;
      date.textContent = new Date(order.created_at).toLocaleString("ko-KR");
      card.append(title, details, date);
      fragment.append(card);
    }
    ordersList.replaceChildren(fragment);
  }

  async function loadOrders() {
    if (!client || !currentSession?.user || authBusy) return;
    const userId = currentSession.user.id;
    const version = memberVersion;
    const request = ++ordersRequest;
    const isCurrent = () => sameMember(version, userId) && request === ordersRequest;
    ordersBusy = true;
    ordersList.replaceChildren();
    ordersList.setAttribute("aria-busy", "true");
    updatePurchaseButtons();
    messageAt(ordersStatus, "주문을 불러오는 중입니다…");
    try {
      const orders = [];
      let offset = 0;
      let total;
      do {
        // user_id 필터는 조회 범위를 지정하며 최종 접근 권한은 DB의 RLS가 제한합니다.
        const { data, error, count } = await client.from("orders")
          .select("id, book_title, quantity, unit_price, created_at", { count: "exact" })
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, offset + 99);
        if (error) throw error;
        if (!isCurrent()) return;
        if (!Array.isArray(data)) throw new Error("주문 응답 형식 오류");
        orders.push(...data);
        offset += data.length;
        total = count;
        if (!data.length) break;
      } while (total !== null ? offset < total : offset % 100 === 0);
      if (!isCurrent()) return;
      renderOrders(orders);
      messageAt(ordersStatus, orders.length ? `${orders.length}건의 주문이 있습니다.` : "아직 주문 내역이 없습니다.");
    } catch (_error) {
      if (isCurrent()) messageAt(ordersStatus, "주문을 불러오지 못했습니다. 잠시 후 새로고침해 주세요.", true);
    } finally {
      if (isCurrent()) {
        ordersBusy = false;
        ordersList.setAttribute("aria-busy", "false");
        updatePurchaseButtons();
      }
    }
  }

  refreshOrders.addEventListener("click", () => { void loadOrders(); });

  async function purchaseBook(book, quantityInput) {
    if (purchaseBusy || authBusy || !authReady) return;
    if (!currentSession?.user) {
      messageAt(purchaseStatus, "구매하려면 먼저 로그인해 주세요.", true);
      authEmail.focus();
      return;
    }
    const quantity = quantityInput.valueAsNumber;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      messageAt(purchaseStatus, "수량은 1~10 사이의 정수로 입력해 주세요.", true);
      quantityInput.focus();
      return;
    }
    const userId = currentSession.user.id;
    const version = memberVersion;
    if (!window.confirm(`도서: ${book.title}\n수량: ${quantity}권\n예상 금액: ${won.format(book.price * quantity)}\n\n실제 결제 없는 모의 구매입니다. 구매하시겠습니까?\n최종 금액은 구매 시점의 도서 가격으로 저장됩니다.`)) return;
    if (!sameMember(version, userId)) return;
    purchaseBusy = true;
    updatePurchaseButtons();
    messageAt(purchaseStatus, "모의 구매를 처리하는 중입니다…");
    try {
      // 사용자 ID, 제목, 가격은 전달하지 않고 DB 함수에서 결정합니다.
      const { error } = await client.rpc("purchase_book", { p_book_id: book.id, p_quantity: quantity });
      if (error) throw error;
      if (!sameMember(version, userId)) return;
      messageAt(purchaseStatus, "모의 구매가 완료되었습니다");
      await loadOrders();
    } catch (_error) {
      if (sameMember(version, userId)) {
        messageAt(purchaseStatus, "모의 구매를 완료하지 못했습니다. 내 주문을 새로고침하여 처리 여부를 확인해 주세요.", true);
      }
    } finally {
      purchaseBusy = false;
      updatePurchaseButtons();
    }
  }

  function setAuthStatus(message, isError = false) {
    authStatus.textContent = message;
    authStatus.classList.toggle("error", isError);
  }

  function renderAuth() {
    const signedIn = Boolean(currentSession?.user);
    authUser.textContent = signedIn
      ? `${currentSession.user.email} 님으로 로그인했습니다.`
      : authReady ? "로그인하거나 새 계정을 만들어 주세요." : "로그인 상태를 확인하는 중입니다…";
    authForm.hidden = signedIn;
    logoutButton.hidden = !signedIn;
    authFields.disabled = !authReady || authBusy;
    // fieldset과 개별 버튼 모두 비활성화하여 중복 요청을 막습니다.
    authForm.querySelectorAll("button").forEach((button) => {
      button.disabled = !authReady || authBusy;
    });
    logoutButton.disabled = !authReady || authBusy;
    authForm.setAttribute("aria-busy", String(authBusy));
    updatePurchaseButtons();
  }

  function authErrorMessage(error) {
    const messages = {
      invalid_credentials: "이메일 또는 비밀번호가 올바르지 않습니다.",
      email_not_confirmed: "이메일 확인이 필요합니다. 받은 메일의 확인 링크를 눌러 주세요.",
      user_already_exists: "이미 가입된 이메일입니다. 로그인해 주세요.",
      email_exists: "이미 가입된 이메일입니다. 로그인해 주세요.",
      weak_password: "비밀번호가 보안 기준에 맞지 않습니다. 더 길고 복잡하게 입력해 주세요.",
      over_email_send_rate_limit: "이메일 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
      over_request_rate_limit: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
      signup_disabled: "현재 회원가입이 비활성화되어 있습니다.",
      email_address_invalid: "사용할 수 없는 이메일 주소입니다. 주소를 확인해 주세요.",
      validation_failed: "이메일과 비밀번호의 형식을 확인해 주세요.",
      session_not_found: "로그인 세션을 찾을 수 없습니다. 다시 로그인해 주세요.",
    };
    return messages[error?.code] || "인증 요청을 처리하지 못했습니다. 입력 내용과 네트워크 연결을 확인하고 다시 시도해 주세요.";
  }

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client || !authReady || authBusy) return;
    const signingUp = event.submitter?.value === "signup";
    authBusy = true;
    renderAuth();
    setAuthStatus(signingUp ? "회원가입 중입니다…" : "로그인 중입니다…");
    try {
      // 비밀번호는 Auth 요청에만 사용하며 별도 저장하거나 출력하지 않습니다.
      const credentials = { email: authEmail.value.trim(), password: authPassword.value };
      const { data, error } = signingUp
        ? await client.auth.signUp(credentials)
        : await client.auth.signInWithPassword(credentials);
      if (error) throw error;
      updateSession(data.session);
      setAuthStatus(signingUp
        ? data.session ? "회원가입이 완료되었으며 로그인했습니다."
          : "가입 신청을 처리했습니다. 이메일 확인이 필요합니다. 받은 메일의 확인 링크를 누른 뒤 로그인해 주세요."
        : "로그인했습니다.");
    } catch (error) {
      setAuthStatus(authErrorMessage(error), true);
    } finally {
      authPassword.value = "";
      authBusy = false;
      renderAuth();
      if (currentSession?.user) void loadOrders();
    }
  });

  logoutButton.addEventListener("click", async () => {
    if (!client || !authReady || authBusy) return;
    authBusy = true;
    // 로그아웃 요청 즉시 이전 주문과 진행 중 요청의 화면 반영을 무효화합니다.
    ++memberVersion;
    clearOrders();
    messageAt(purchaseStatus, "");
    messageAt(ordersStatus, "로그아웃 중입니다…");
    renderAuth();
    setAuthStatus("로그아웃 중입니다…");
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      updateSession(null);
      authForm.reset();
      setAuthStatus("로그아웃했습니다.");
    } catch (error) {
      setAuthStatus(authErrorMessage(error), true);
    } finally {
      authBusy = false;
      renderAuth();
      if (currentSession?.user) void loadOrders();
    }
  });

  function initializeAuth() {
    // 콜백에서는 Auth API를 호출하지 않고 화면만 갱신합니다.
    client.auth.onAuthStateChange((_event, session) => {
      updateSession(session);
      authReady = true;
      if (session) authPassword.value = "";
      renderAuth();
    });
  }

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("error", isError);
  }

  function renderBooks(books) {
    const fragment = document.createDocumentFragment();
    for (const book of books) {
      const card = document.createElement("article");
      card.className = "book-card";
      card.dataset.bookId = String(book.id);
      const mark = document.createElement("div");
      mark.className = "book-mark";
      mark.setAttribute("aria-hidden", "true");
      mark.textContent = "▤";
      const title = document.createElement("h3");
      title.textContent = book.title;
      const author = document.createElement("p");
      author.className = "book-author";
      author.textContent = `${book.author} 지음`;
      const price = document.createElement("p");
      price.className = "book-price";
      price.textContent = won.format(book.price);
      card.append(mark, title, author, price);
      const controls = document.createElement("div");
      controls.className = "purchase-controls";
      const label = document.createElement("label");
      label.htmlFor = `quantity-${book.id}`;
      label.textContent = "수량 (1~10권)";
      const quantity = document.createElement("input");
      quantity.id = label.htmlFor;
      quantity.type = "number";
      quantity.min = "1";
      quantity.max = "10";
      quantity.step = "1";
      quantity.value = "1";
      quantity.required = true;
      quantity.setAttribute("aria-label", `${book.title} 구매 수량`);
      const purchase = document.createElement("button");
      purchase.type = "button";
      purchase.className = "purchase-button";
      purchase.textContent = "모의 구매";
      purchase.addEventListener("click", () => { void purchaseBook(book, quantity); });
      controls.append(label, quantity, purchase);
      card.append(controls);
      fragment.append(card);
    }
    list.replaceChildren(fragment);
    updatePurchaseButtons();
  }

  async function loadBooks() {
    const requestId = ++latestRequest;
    const keyword = input.value.trim();
    heading.textContent = keyword ? `“${keyword}” 검색 결과` : "전체 도서";
    list.replaceChildren();
    list.setAttribute("aria-busy", "true");
    setStatus("도서를 불러오는 중입니다…");

    try {
      // 응답 제한에 걸려 도서가 누락되지 않도록 페이지별로 실제 DB를 조회합니다.
      const books = [];
      const pageSize = 100;
      let offset = 0;
      let total = null;
      do {
        let query = client.from("books")
          .select("id, title, author, price", { count: "exact" })
          .order("id", { ascending: true });
        if (keyword) {
          // LIKE의 특수문자를 이스케이프해 입력한 제목 자체를 포함 검색합니다.
          const escaped = keyword.replace(/[\\%_]/g, "\\$&");
          query = query.ilike("title", `%${escaped}%`);
        }
        const { data, error, count } = await query.range(offset, offset + pageSize - 1);
        if (error) throw error;
        if (requestId !== latestRequest) return;
        if (!Array.isArray(data)) throw new Error("도서 응답 형식이 올바르지 않습니다.");
        total = count;
        books.push(...data);
        offset += data.length;
        if (data.length === 0) break;
      } while (total !== null ? offset < total : offset % pageSize === 0);

      renderBooks(books);
      setStatus(books.length > 0
        ? `${books.length.toLocaleString("ko-KR")}권의 도서를 찾았습니다.`
        : keyword ? "검색 결과가 없습니다. 다른 제목으로 검색해 보세요." : "등록된 도서가 없습니다.");
    } catch (error) {
      if (requestId !== latestRequest) return;
      const detail = error instanceof Error || typeof error?.message === "string"
        ? error.message : "알 수 없는 오류";
      setStatus(`도서를 불러오지 못했습니다. 연결 설정과 네트워크를 확인한 뒤 다시 검색해 주세요. (${detail})`, true);
    } finally {
      if (requestId === latestRequest) list.setAttribute("aria-busy", "false");
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (client) void loadBooks();
  });
  showAll.addEventListener("click", () => {
    input.value = "";
    if (client) void loadBooks();
  });

  try {
    const config = window.BOOKSTORE_CONFIG;
    if (!config?.SUPABASE_URL || !config?.SUPABASE_PUBLISHABLE_KEY
      || config.SUPABASE_URL === "YOUR_SUPABASE_PROJECT_URL"
      || config.SUPABASE_PUBLISHABLE_KEY === "YOUR_SUPABASE_PUBLISHABLE_KEY") {
      throw new Error("config.js에 Project URL과 Publishable key를 입력해 주세요.");
    }
    if (!window.supabase?.createClient) {
      throw new Error("Supabase SDK를 불러오지 못했습니다. 네트워크 연결 후 새로고침해 주세요.");
    }
    client = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY);
    initializeAuth();
    void loadBooks();
  } catch (error) {
    setStatus(error.message, true);
    setAuthStatus(error.message, true);
    authUser.textContent = "회원 기능을 사용할 수 없습니다.";
    list.setAttribute("aria-busy", "false");
  }
})();
