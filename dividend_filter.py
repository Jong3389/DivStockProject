import yfinance as yf
import pandas as pd
import requests
import io
import json
import time
import random
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime

# 1. 단기채 통합 제외 리스트
SHORT_TERM_BOND_TICKERS = {"SGOV", "BIL", "SHV", "USFR", "TFLO", "TBIL"}

# 유명 종목 필터링 기준 상수
MIN_STOCK_MARKET_CAP = 10_000_000_000   # 개별 주식 시총
#MIN_STOCK_MARKET_CAP = 3_000_000_000
MIN_ETF_TOTAL_ASSETS = 1_000_000_000    # ETF 운용자산
#MIN_ETF_TOTAL_ASSETS = 300_000_000
MIN_AVG_VOLUME = 300_000                # 일평균 거래량
#MIN_AVG_VOLUME = 200_000

yf.set_tz_cache_location("./")

def save_tickers(tickers: list[str], filepath: str = "tickers.json"):
    payload = {
        "updated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "count": len(tickers),
        "tickers": sorted(tickers)
    }
    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    print(f"저장 완료: {filepath} (총 {len(tickers)}개)")

def load_tickers(filepath: str = "tickers.json") -> list[str]:
    try:
        with open(filepath, "r", encoding="utf-8") as f:
            data = json.load(f)
        print(f"불러오기 완료: {data['updated_at']} 기준 {data['count']}개")
        return data["tickers"]
    except Exception:
        return []

def get_all_us_tickers() -> list[str]:
    """NASDAQ 공식 서버에서 미국 증시(NASDAQ, NYSE, AMEX) 전 종목(주식+ETF) 티커를 가져옵니다."""
    urls = [
        "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt",
        "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt",
    ]
    tickers = set()

    for url in urls:
        resp = requests.get(url, timeout=15)
        resp.raise_for_status()
        df = pd.read_csv(io.StringIO(resp.text), sep="|")

        # 첫 번째 컬럼(Symbol 또는 ACT Symbol) 추출 및 마지막 요약 행 제거
        col_name = df.columns[0]
        valid_symbols = df[col_name].dropna().astype(str)

        for sym in valid_symbols:
            sym = sym.strip()
            # 특수문자($, . 등)가 포함된 우선주/워런트 및 메타데이터 행 제외
            if sym.isalpha() and len(sym) <= 5:
                # 5글자인 경우 추가 예외 적용
                if len(sym) == 5 and sym[-1] not in ("W", "R", "U", "Q"):
                    tickers.add(sym)
                elif len(sym) < 5:
                    tickers.add(sym)

    print(f"총 {len(tickers)}개의 미국 상장 전 종목 티커를 확보했습니다.")
    return sorted(list(tickers))

def filter_by_volume(tickers: list[str], chunk_size: int = 200) -> list[str]:
    """
    yf.download로 최근 1개월(또는 10일) 거래량을 일괄 조회해
    MIN_AVG_VOLUME 이상인 티커만 빠르게 1차 필터링합니다.
    기존 티커 모음집에서 거래량 기준으로 필터링 진행
    """
    passed_tickers = []
    total = len(tickers)

    for i in range(0, total, chunk_size):
        chunk = tickers[i : i + chunk_size]
        batch_num = (i // chunk_size) + 1
        total_batches = (total + chunk_size - 1) // chunk_size

        try:
            # 최근 1개월(1mo) 일봉 데이터를 한 번의 배치로 다운로드
            # threads=True로 내부 병렬 다운로드 수행 (청크당 1회 호출이므로 429에 안전)
            df = yf.download(
                tickers=chunk,
                period="1mo",
                interval="1d",
                group_by="column",
                auto_adjust=False,
                progress=False,
                threads=True,
            )

            if df.empty or "Volume" not in df:
                print(f"[{batch_num}/{total_batches}] 데이터 비어있음, 스킵")
                continue

            vol_df = df["Volume"]

            # 청크에 티커가 1개만 남은 경우 Series로 반환되므로 DataFrame으로 통일
            if isinstance(vol_df, pd.Series):
                vol_df = vol_df.to_frame(name=chunk[0])

            # 각 티커별 일평균 거래량 계산 (결측치 제외 평균)
            avg_volumes = vol_df.mean(skipna=True)

            # 기준치 이상인 티커만 추출
            valid = avg_volumes[avg_volumes >= MIN_AVG_VOLUME].index.tolist()
            passed_tickers.extend(valid)

            print(
                f"[{batch_num}/{total_batches}] 처리 완료 "
                f"(누적 통과: {len(passed_tickers)} / {min(i + chunk_size, total)}개)"
            )

        except Exception as e:
            print(f"[{batch_num}/{total_batches}] 배치 에러 -> {type(e).__name__}: {e}")
            # 429 감지 시 60초 대기
            if "429" in str(e) or "RateLimit" in type(e).__name__:
                print("Rate Limit 감지: 60초 대기 후 진행...")
                time.sleep(60)

        # 배치 간 짧은 랜덤 대기 (Rate Limit 방지)
        time.sleep(random.uniform(1.5, 3.0))
    print(f"일평균 거래량을 기준으로 총 {len(passed_tickers)}개의 티커를 분류하였습니다.")
    return sorted(passed_tickers)

def is_famous_asset(info: dict) -> bool:
    """유명 종목(대형 우량주 또는 메이저 ETF) 여부 판별"""
    quote_type = info.get("quoteType")  # 'EQUITY' 또는 'ETF'
    avg_volume = info.get("averageVolume") or 0

    # 공통 조건: 일평균 거래량 미달 시 제외
    if avg_volume < MIN_AVG_VOLUME:
        return False

    #print(f'{info.get("marketCap")}, {info.get("totalAssets")}')
    if quote_type == "EQUITY": # 주식인 경우
        market_cap = info.get("marketCap") or 0
        return market_cap >= MIN_STOCK_MARKET_CAP

    elif quote_type == "ETF": # 
        total_assets = info.get("totalAssets") or 0
        return total_assets >= MIN_ETF_TOTAL_ASSETS

    # 우선주(PREFERRED), 뮤추얼펀드 등 기타 상품 제외
    return False

def classify_dividend_tier(annual_yield: float) -> tuple[str, str]:
    """배당률에 따른 분류 및 리스크 등급(저/중/고) 반환"""
    if 3.0 <= annual_yield < 5.0:
        return "GENERAL_DIVIDEND", "LOW"
    elif 5.0 <= annual_yield < 10.0:
        return "HIGH_DIVIDEND", "MEDIUM"
    else:
        return "ULTRA_HIGH_DIVIDEND", "HIGH"

def get_annual_yield(info:dict) -> float:
    #print(f"{info.get('yield')}, {info.get('dividendYield')}, {info.get('trailingAnnualDividendYield')}")
    
    # 1순위: ETF용 'yield' (소수점 형태. 예: 0.034 -> 3.4%)
    etf_yield = info.get("yield")
    if etf_yield is not None:
        return round(etf_yield * 100, 2)

    # 2순위: 일반 주식용 'dividendYield' (이미 % 단위 숫자로 들어오는 경우가 많음. 예: 3.4 -> 3.4%)
    raw_yield = info.get("dividendYield")
    if raw_yield is not None:
        # 간혹 1보다 작은 소수점으로 오는 예외 방어 (배당률이 100% 넘는 경우는 극히 드묾)
        return round(raw_yield, 2)

    # 3순위: trailingAnnualDividendYield (대부분 소수점 형태로 일관적임. 예: 0.034 -> 3.4%)
    div_yield = info.get("trailingAnnualDividendYield")
    if (div_yield is not None) and (div_yield > 0.0):
        return round(div_yield * 100, 2)

    return 0.0  # 배당 없음

def process_single_ticker(symbol: str) -> dict | None:
    """개별 종목을 조회해 조건(배당률 3% 이상)에 맞으면 정제된 딕셔너리 반환"""
    if symbol in SHORT_TERM_BOND_TICKERS:
        return None
    try:
        time.sleep(random.uniform(0.5, 1.0))
        ticker = yf.Ticker(symbol)

        # 거래량과 시가총액을 비교하여 필터링
        if not is_famous_asset(ticker.info):
            return None

        # 배당 이력 먼저 확인 (배당 없는 종목을 빠르게 걸러내어 속도 향상)
        divs = ticker.dividends
        if divs.empty:
            return None
        
        cutoff_date = pd.Timestamp.now(tz=divs.index.tz) - pd.Timedelta(days=370)
        recent_divs = divs[divs.index >= cutoff_date]
        if len(recent_divs) < 4: # 0 ~ 3회 지급 필터링
            return None
        """
        # 최근 종가 확인
        hist = ticker.history(period="5d")
        if hist.empty:
            return None
        latest_price = float(hist["Close"].iloc[-1])
        if latest_price <= 0:
            return None
        """

        # 연환산 배당률 계산
        #annual_yield = float(recent_divs.sum()) / latest_price
        #annual_yield = ticker.info.get("dividendYield")
        annual_yield = get_annual_yield(ticker.info)
        #print(annual_yield)

        # 3% 미만 제외
        if annual_yield < 3.0:
            return None

        tier, risk_level = classify_dividend_tier(annual_yield)
        pay_months = sorted(list(set(recent_divs.index.month.tolist())))

        info = ticker.info
        short_name = info.get("shortName") or info.get("longName") or symbol

        return {
            "ticker": symbol,
            "name": short_name,
            "type": info.get("quoteType"),
            "tier": tier,
            "risk": risk_level,
            "annualYield": round(annual_yield, 4),
            "payFrequency": len(recent_divs)
            #"payMonths": pay_months,
        }
    except Exception as e:
        #print(f"Error on {ticker} -> {type(e).__name__}: {e}")
        return None

def build_short_term_bond_entry() -> dict:
    """단기채 통합 항목(SGOV 기준) 별도 생성"""
    ticker = yf.Ticker("SGOV")
    hist = ticker.history(period="5d")
    divs = ticker.dividends

    latest_price = float(hist["Close"].iloc[-1])
    cutoff_date = pd.Timestamp.now(tz=divs.index.tz) - pd.Timedelta(days=365)
    recent_divs = divs[divs.index >= cutoff_date]
    annual_yield = float(recent_divs.sum()) / latest_price

    return {
        "ticker": "SGOV",
        "name": "미국 초단기 국채 통합",
        "type": ticker.info.get("quoteType"),
        "tier": "SHORT_TERM_BOND",
        "risk": "VERY_LOW",
        "annualYield": round(annual_yield*100, 2),
        "payFrequency": 12,
        #"payMonths": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        #"includedTickers": sorted(list(SHORT_TERM_BOND_TICKERS)),
    }

def data_output(result_data):
    output_path = "dividends.json"
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(result_data, f, ensure_ascii=False, indent=2)

    print(f"\n스크리닝 완료! 조건을 통과한 총 {len(result_data['assets'])}개 종목이 '{output_path}'에 저장되었습니다.")

def main():
    # 1. 전 종목 티커 자동 수집 (약 12,000여 개)
    all_tickers = load_tickers()

    if len(all_tickers) <= 0 or len(all_tickers) >= 10000:
        all_tickers = get_all_us_tickers()
        all_tickers = filter_by_volume(all_tickers)
        save_tickers(all_tickers)

    result_data = {
        "updatedAt": datetime.now().strftime("%Y-%m-%d"),
        "assets": {},
    }

    # 수량 제한 후 테스트
    #all_tickers = all_tickers[0:50]

    # 단기채 통합 항목 별도 추가
    result_data["assets"]["SGOV"] = build_short_term_bond_entry()

    # 2. 병렬 처리로 전 종목 스크리닝 (동시 워커 3개로 진행 - 너무 높으면 Yahoo에서 IP 차단)
    print("전 종목 배당 데이터 스크리닝 시작...")
    completed = 0
    total = len(all_tickers)

    with ThreadPoolExecutor(max_workers=3) as executor:
        future_to_symbol = {
            executor.submit(process_single_ticker, sym): sym for sym in all_tickers
        }

        for future in as_completed(future_to_symbol):
            completed += 1
            if completed % 100 == 0:
                print(f"진행률: {completed} / {total} ({completed/total:.1%})")
                data_output(result_data) # 중간 저장
                time.sleep(5) # 저장 후 5초 대기

            parsed = future.result()
            if parsed:
                result_data["assets"][parsed["ticker"]] = parsed

    # 4. 최종 결과 저장
    data_output(result_data)


if __name__ == "__main__":
    main()