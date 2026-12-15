-- 기존 데이터를 변경하지 않고 books / orders / purchase_book의 보안을 강화합니다.
-- 기존 초기 database.sql이 적용된 프로젝트에서 postgres 역할로 실행하세요.
-- 이 파일은 재실행할 수 있으며 테이블이나 주문을 삭제하지 않습니다.
BEGIN;

ALTER TABLE public.books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- 웹 역할에 부여된 기본 테이블/시퀀스 변경 권한을 회수합니다.
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.books, public.orders FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON SEQUENCE public.books_id_seq, public.orders_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.books TO anon, authenticated;
GRANT SELECT ON public.orders TO authenticated;

-- 기존에 다른 허용 정책이 추가되었더라도 제한 정책과 AND로 결합합니다.
-- 기존 정책을 삭제하지 않고 본인 주문 이외의 조회와 직접 변경을 차단합니다.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid = 'public.orders'::regclass AND polname = 'orders_security_select_guard') THEN
        CREATE POLICY orders_security_select_guard ON public.orders AS RESTRICTIVE
            FOR SELECT TO PUBLIC USING (false);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid = 'public.orders'::regclass AND polname = 'orders_security_insert_guard') THEN
        CREATE POLICY orders_security_insert_guard ON public.orders AS RESTRICTIVE
            FOR INSERT TO PUBLIC WITH CHECK (false);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid = 'public.orders'::regclass AND polname = 'orders_security_update_guard') THEN
        CREATE POLICY orders_security_update_guard ON public.orders AS RESTRICTIVE
            FOR UPDATE TO PUBLIC USING (false) WITH CHECK (false);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid = 'public.orders'::regclass AND polname = 'orders_security_delete_guard') THEN
        CREATE POLICY orders_security_delete_guard ON public.orders AS RESTRICTIVE
            FOR DELETE TO PUBLIC USING (false);
    END IF;
END;
$$;

ALTER POLICY orders_security_select_guard ON public.orders TO PUBLIC
    USING (
        (SELECT auth.role()) = 'authenticated'
        AND (SELECT auth.uid()) = user_id
        AND NOT COALESCE(((SELECT auth.jwt()) ->> 'is_anonymous')::boolean, false)
    );
ALTER POLICY orders_security_insert_guard ON public.orders TO PUBLIC WITH CHECK (false);
ALTER POLICY orders_security_update_guard ON public.orders TO PUBLIC USING (false) WITH CHECK (false);
ALTER POLICY orders_security_delete_guard ON public.orders TO PUBLIC USING (false);

-- 정적 SQL과 타입이 정해진 매개변수만 사용합니다. 동적 EXECUTE는 사용하지 않습니다.
CREATE OR REPLACE FUNCTION public.purchase_book(p_book_id integer, p_quantity integer)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id uuid := auth.uid();
    v_book public.books%ROWTYPE;
    v_order public.orders%ROWTYPE;
BEGIN
    IF v_user_id IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
        OR COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
        RAISE EXCEPTION '로그인이 필요합니다.' USING ERRCODE = '42501';
    END IF;

    IF p_quantity IS NULL OR p_quantity NOT BETWEEN 1 AND 10 THEN
        RAISE EXCEPTION '수량은 1~10 사이의 정수여야 합니다.' USING ERRCODE = '22023';
    END IF;
    IF p_book_id IS NULL OR p_book_id < 1 THEN
        RAISE EXCEPTION '존재하지 않는 도서입니다.' USING ERRCODE = '22023';
    END IF;

    -- 같은 회원의 동시 요청을 직렬화하여 별도 브라우저/API의 제한 우회를 막습니다.
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('purchase_book:' || v_user_id::text, 0)
    );
    -- 클라이언트 버튼 비활성화와 별개로 서버에서 구매 남용을 제한합니다.
    IF (SELECT count(*) FROM public.orders WHERE user_id = v_user_id
        AND created_at >= pg_catalog.statement_timestamp() - interval '1 minute') >= 10
        OR (SELECT count(*) FROM public.orders WHERE user_id = v_user_id
        AND created_at >= pg_catalog.statement_timestamp() - interval '24 hours') >= 100 THEN
        RAISE EXCEPTION '구매 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' USING ERRCODE = 'P0001';
    END IF;

    -- 조회부터 주문 저장까지 가격과 제목이 동시에 변경되지 않도록 잠급니다.
    SELECT b.* INTO v_book FROM public.books AS b WHERE b.id = p_book_id FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '존재하지 않는 도서입니다.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.orders (user_id, book_id, book_title, quantity, unit_price)
    VALUES (v_user_id, v_book.id, v_book.title, p_quantity, v_book.price)
    RETURNING * INTO v_order;
    RETURN v_order;
END;
$$;

-- 소유자만 직접 INSERT할 수 있고 웹에는 함수 실행 권한만 줍니다.
ALTER FUNCTION public.purchase_book(integer, integer) OWNER TO postgres;
REVOKE ALL PRIVILEGES ON FUNCTION public.purchase_book(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_book(integer, integer) TO authenticated;

COMMIT;
