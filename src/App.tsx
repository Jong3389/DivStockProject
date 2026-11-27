import { useState, useRef } from 'react';
import { ComposedChart, Line, Bar, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { Download, TrendingUp, ShieldCheck, DollarSign, Plus, Trash2, Calendar } from 'lucide-react';
import './App.css';
import dividendData from './assets/dividends.json';

/**
 * 외부 JSON 데이터를 기반으로 투자 자산 데이터 생성
 * id: 자산 식별자 (ticker)
 * name: 표시 이름
 * rate: 연간 수익률 (%)
 * type: 자산 유형 (bond/stock) - tier 정보를 기반으로 매핑
 * risk: 위험도 (low/mid/high) - risk 정보를 기반으로 매핑
 */
const ASSET_DATA = Object.values(dividendData.assets).map((asset: any) => ({
  id: asset.ticker.toLowerCase(),
  name: `${asset.ticker} (${asset.name})`, // 티커와 전체 이름을 함께 표시
  rate: asset.annualYield,
  type: asset.tier.includes('BOND') ? 'bond' : 'stock',
  risk: asset.risk.toLowerCase().includes('low') ? 'low' : 
        asset.risk.toLowerCase().includes('mid') ? 'mid' : 'high'
}));

export default function DividendCalculator() {
  // --- Refs ---
  const chartRef = useRef<HTMLDivElement>(null); // 차트 이미지 캡처를 위한 Ref

  // --- 입력 상태 관리 (Input State) ---
  const [principal, setPrincipal] = useState(1000); // 초기 투자금 (단위: 만원)
  const [isPrincipalFocused, setIsPrincipalFocused] = useState(false); // 초기 투자금 필드 포커스 여부
  const [monthlyAddition, setMonthlyAddition] = useState(50); // 월 적립금 (단위: 만원)
  const [isMonthlyFocused, setIsMonthlyFocused] = useState(false); // 월 적립금 필드 포커스 여부
  const [duration, setDuration] = useState(10); // 투자 기간 (5~20년)
  
  // 포트폴리오 구성 상태 관리 (Portfolio State)
  const [portfolio, setPortfolio] = useState<{ assetId: string, weight: number }[]>(
    ASSET_DATA.length > 0 ? [{ assetId: ASSET_DATA[0].id, weight: 100 }] : []
  );
  
  // 추가할 자산 선택 상태
  const [selectedAssetToAdd, setSelectedAssetToAdd] = useState<string>('');
  // 자산 검색어 상태
  const [searchTerm, setSearchTerm] = useState<string>('');

  // 배당 수익률 필터 상태 (리스크 구간별)
  const [yieldFilters, setYieldFilters] = useState({
    general: true,   // 일반 배당
    high: true,      // 고배당
    veryHigh: true   // 초고배당
  });

  const [isReinvest, setIsReinvest] = useState(true); // 배당금 재투자 여부

  // --- 결과 상태 관리 (Result State) ---
  const [results, setResults] = useState<any[]>([]); // 시뮬레이션 결과 데이터
  const [isCalculated, setIsCalculated] = useState(false); // 계산 수행 여부
  const [portfolioYield, setPortfolioYield] = useState(0); // 포트폴리오 연배당률

  // 필터링 및 아직 추가되지 않은 자산 목록
  const remainingAssets = ASSET_DATA.filter(asset => {
    // 이미 포트폴리오에 있는 자산 제외
    if (portfolio.find(p => p.assetId === asset.id)) return false;

    // 검색어 필터링 (티커 또는 이름에 포함된 경우)
    if (searchTerm && !asset.name.toLowerCase().includes(searchTerm.toLowerCase())) return false;

    // 수익률 기준 필터링
    if (asset.rate < 5) return yieldFilters.general;
    else if (asset.rate < 10) return yieldFilters.high;
    return yieldFilters.veryHigh;
  });

  /**
   * 포트폴리오에 자산 추가
   */
  const handleAddAsset = () => {
    if (selectedAssetToAdd) {
      setPortfolio([...portfolio, { assetId: selectedAssetToAdd, weight: 0 }]);
      setSelectedAssetToAdd(''); // 추가 후 선택 초기화
      setSearchTerm(''); // 검색어 초기화
    }
  };

  /**
   * 필터 체크박스 핸들러
   */
  const handleFilterChange = (key: keyof typeof yieldFilters) => {
    setYieldFilters(prev => ({ ...prev, [key]: !prev[key] }));
    setSelectedAssetToAdd(''); // 필터 변경 시 현재 선택 초기화
  };

  /**
   * 포트폴리오에서 자산 삭제
   */
  const handleRemoveAsset = (id: string) => {
    if (portfolio.length > 1) {
      setPortfolio(portfolio.filter(p => p.assetId !== id));
    }
  };

  /**
   * 자산별 비중 변경
   */
  const handleWeightChange = (id: string, weight: number) => {
    setPortfolio(portfolio.map(p => 
      p.assetId === id ? { ...p, weight: Math.max(0, Math.min(100, weight)) } : p
    ));
  };

  /**
   * 자산 종류 변경
   */
  const handleAssetTypeChange = (oldId: string, newId: string) => {
    setPortfolio(portfolio.map(p => 
      p.assetId === oldId ? { ...p, assetId: newId } : p
    ));
  };

  /**
   * 균등 분할
   */
  const handleEqualizeWeights = () => {
    const equalWeight = Math.floor(100 / portfolio.length);
    const newPortfolio = portfolio.map((p, index) => ({
      ...p,
      weight: index === portfolio.length - 1 ? 100 - (equalWeight * (portfolio.length - 1)) : equalWeight
    }));
    setPortfolio(newPortfolio);
  };

  // 총 비중 합계
  const totalWeight = portfolio.reduce((sum, p) => sum + p.weight, 0);

  /**
   * 시뮬레이션 실행 함수
   * '계산하기' 버튼 클릭 시 호출됨
   */
  const handleCalculate = () => {
    if (totalWeight !== 100) return;

    const TAX_RATE = 0.154; // 배당소득세율 (15.4%)
    // 가중 평균 수익률 계산
    const weightedRate = portfolio.reduce((sum, p) => {
      const asset = ASSET_DATA.find(a => a.id === p.assetId);
      return sum + ((asset?.rate || 0) * (p.weight / 100));
    }, 0);

    setPortfolioYield(weightedRate);

    const annualRate = weightedRate / 100;
    const monthlyRate = annualRate / 12;

    let currentAsset = principal;
    let totalGrossDividends = 0;
    let totalTax = 0;
    const simulationResult = [];

    // 설정된 기간(duration) 동안 시뮬레이션 루프
    for (let year = 1; year <= duration; year++) {
      let yearlyGrossDividend = 0;
      let yearlyTax = 0;

      // 12개월 루프
      for (let month = 1; month <= 12; month++) {
        currentAsset += monthlyAddition;
        const monthlyGrossDividend = currentAsset * monthlyRate;
        const monthlyTax = monthlyGrossDividend * TAX_RATE;
        const monthlyNetDividend = monthlyGrossDividend - monthlyTax;
        
        yearlyGrossDividend += monthlyGrossDividend;
        yearlyTax += monthlyTax;
        
        totalGrossDividends += monthlyNetDividend;
        totalTax += monthlyTax;

        if (isReinvest) {
          currentAsset += monthlyNetDividend; // 세후 배당금 재투자
        }
      }

      simulationResult.push({
        year: `${year}년차`,
        총자산: Math.round(currentAsset + (isReinvest ? 0 : totalGrossDividends)),
        당해배당금: Math.round(yearlyGrossDividend),
        당해세금: Math.round(yearlyTax),
        당해세후배당금: Math.round(yearlyGrossDividend - yearlyTax),
        누적세금: Math.round(totalTax),
        누적배당금: Math.round(totalGrossDividends)
      });
    }

    setResults(simulationResult);
    setIsCalculated(true);
  };

  // 최종 결과 (마지막 연도 데이터)
  const finalData = results.length > 0 ? results[results.length - 1] : null;

  // 총 투자 원금 계산
  const totalInvestedPrincipal = principal + (monthlyAddition * 12 * duration);
  // 자산 수익률 계산
  const totalReturnRate = finalData ? ((finalData.총자산 - totalInvestedPrincipal) / totalInvestedPrincipal) * 100 : 0;

  /**
   * 포트폴리오 리스크 및 비중을 분석하여 투자 성향 반환
   */
  const getInvestmentType = () => {
    if (portfolio.length === 0) return null;
    
    const riskScore = portfolio.reduce((sum, p) => {
      const asset = ASSET_DATA.find(a => a.id === p.assetId);
      // 리스크 점수: low=1, mid=2, high=3
      const riskValue = asset?.risk === 'low' ? 1 : asset?.risk === 'mid' ? 2 : 3;
      return sum + (riskValue * (p.weight / 100));
    }, 0);
    console.log(riskScore);

    if (riskScore <= 1.5) return 'conservative'; // 안정형
    if (riskScore <= 2.5) return 'balanced';     // 배당성장형
    return 'aggressive';                         // 고배당형
  };

  const investmentType = getInvestmentType();

  /**
   * 시뮬레이션 결과를 CSV 파일로 내보내기
   */
  const handleExportCSV = () => {
    if (results.length === 0) return;
    const headers = "연도,총자산(만원),당해배당금(세전)(만원),배당소득세(만원),세후배당금(만원),누적배당금(세후)(만원)\n";
    const csvRows = results.map(d => `${d.year},${d.총자산},${d.당해배당금},${d.당해세금},${d.당해세후배당금},${d.누적배당금}`);
    const blob = new Blob(["\uFEFF" + headers + csvRows.join("\n")], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "투자_시뮬레이션_결과.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  /**
   * 차트 이미지를 PNG 파일로 내보내기 (SVG to Canvas 변환 방식)
   * Recharts의 모든 레이어(Area, Bar, Line)와 스타일을 보존하여 캡처합니다.
   */
  const handleExportImage = () => {
    if (!chartRef.current) return;

    const svgElement = chartRef.current.querySelector('svg');
    if (!svgElement) return;

    // 1. 원본 SVG의 현재 크기 및 viewBox 가져오기
    const width = svgElement.clientWidth || svgElement.getBoundingClientRect().width;
    const height = svgElement.clientHeight || svgElement.getBoundingClientRect().height;
    const viewBox = svgElement.getAttribute('viewBox') || `0 0 ${width} ${height}`;

    // 2. SVG 복제 및 속성 설정
    const clonedSvg = svgElement.cloneNode(true) as SVGElement;
    clonedSvg.setAttribute('width', width.toString());
    clonedSvg.setAttribute('height', height.toString());
    clonedSvg.setAttribute('viewBox', viewBox);
    
    // 3. 스타일 주입 (모든 레이어가 보이도록 강제 설정 및 폰트 적용)
    const styleElement = document.createElement('style');
    styleElement.textContent = `
      svg { background-color: #ffffff; }
      .recharts-cartesian-grid-horizontal line, 
      .recharts-cartesian-grid-vertical line { stroke: #F3F4F6 !important; stroke-opacity: 1 !important; }
      .recharts-text { fill: #9CA3AF !important; font-size: 12px !important; }
      .recharts-area-area { fill-opacity: 0.3 !important; }
      .recharts-bar-rectangle { fill-opacity: 1 !important; }
      .recharts-line-curve { stroke-opacity: 1 !important; fill: none !important; }
      .recharts-legend-item-text { color: #4e5968 !important; }
      /* 모든 path와 rect가 보이도록 기본 스타일 보강 */
      path, rect { vector-effect: non-scaling-stroke; }
    `;
    clonedSvg.insertBefore(styleElement, clonedSvg.firstChild);

    // 4. SVG 데이터를 문자열로 직렬화
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(clonedSvg);
    
    // 5. Canvas 준비 및 고해상도 설정
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const pixelRatio = 2; // 고해상도 고정
    
    canvas.width = width * pixelRatio;
    canvas.height = height * pixelRatio;
    
    const img = new Image();
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      if (ctx) {
        // 배경색 채우기
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        // 스케일 조정 및 그리기
        ctx.scale(pixelRatio, pixelRatio);
        ctx.drawImage(img, 0, 0);
        
        // 다운로드
        const pngUrl = canvas.toDataURL('image/png');
        const downloadLink = document.createElement('a');
        downloadLink.href = pngUrl;
        downloadLink.download = `투자_시뮬레이션_결과_${new Date().toLocaleDateString()}.png`;
        document.body.appendChild(downloadLink);
        downloadLink.click();
        document.body.removeChild(downloadLink);
        
        URL.revokeObjectURL(url);
      }
    };
    
    img.onerror = () => {
      URL.revokeObjectURL(url);
      alert('이미지 저장 중 오류가 발생했습니다.');
    };

    img.src = url;
  };

  return (
    <div className="max-w-6xl-custom">
      {/* 헤더 섹션 */}
      <header className="">
        <h1 className="">주식 배당금 & 채권 이자 계산기</h1>
        <p className="">복리 재투자 시뮬레이션 및 성향별 포트폴리오 추천</p>
      </header>

      <div className="">
        {/* 왼쪽: 시뮬레이션 설정 패널 */}
        <div className="card-white">
          <div className="">
            <h2 className="p-6">시뮬레이션 설정</h2>
            <div className="">
              {/* 포트폴리오 설정 (Portfolio Selection) */}
              <div className="">
                <div className="p-6">
                  <label className="px-4">포트폴리오 구성</label>
                  
                  {/* 수익률 필터 체크박스 (Risk/Yield Filtering) */}
                  <div className="filter-container pt-4 px-4">
                    <label className="filter-item cursor-pointer">
                      <input 
                        type="checkbox" 
                        className="toss-checkbox"
                        checked={yieldFilters.general}
                        onChange={() => handleFilterChange('general')}
                      />
                      <span className="filter-label">일반 배당</span>
                    </label>
                    <label className="filter-item cursor-pointer">
                      <input 
                        type="checkbox" 
                        className="toss-checkbox"
                        checked={yieldFilters.high}
                        onChange={() => handleFilterChange('high')}
                      />
                      <span className="filter-label">고배당</span>
                    </label>
                    <label className="filter-item cursor-pointer">
                      <input 
                        type="checkbox" 
                        className="toss-checkbox"
                        checked={yieldFilters.veryHigh}
                        onChange={() => handleFilterChange('veryHigh')}
                      />
                      <span className="filter-label">초고배당</span>
                    </label>
                  </div>

                  <div className="profile-select-wrapper pt-4 px-4">
                    <input 
                      type="text"
                      className="toss-input-small mb-2"
                      placeholder="티커 또는 자산명 검색..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                    <div className="profile-select">
                      <select 
                        className="toss-select"
                        value={selectedAssetToAdd}
                        onChange={(e) => setSelectedAssetToAdd(e.target.value)}
                      >
                        <option value="" disabled>
                          {remainingAssets.length > 0 ? "추가할 자산 선택" : "검색 결과 없음"}
                        </option>
                        {remainingAssets.map(asset => (
                          <option key={asset.id} value={asset.id}>
                            {asset.name} ({asset.rate}%)
                          </option>
                        ))}
                      </select>
                      <button 
                        onClick={handleAddAsset}
                        disabled={!selectedAssetToAdd}
                        className="toss-btn toss-btn-secondary">
                        <Plus className="" />
                        추가
                      </button>
                    </div>
                  </div>
                </div>
                <div className="profile-main card-section">
                  <div className="p-6">
                    {portfolio.map((item) => (
                      <div key={item.assetId} className="pb-4 profile-item">
                        <div className="profile-select">
                          <select 
                            className=""
                            value={item.assetId}
                            onChange={(e) => handleAssetTypeChange(item.assetId, e.target.value)}
                          >
                            {ASSET_DATA.map(asset => (
                              <option 
                                key={asset.id} 
                                value={asset.id}
                                disabled={portfolio.some(p => p.assetId === asset.id && p.assetId !== item.assetId)}
                              >
                                {asset.name} ({asset.rate}%)
                              </option>
                            ))}
                          </select>
                          {portfolio.length > 1 && (
                            <button 
                              onClick={() => handleRemoveAsset(item.assetId)}
                              className="toss-btn toss-btn-secondary"
                            >
                              <Trash2 className="" />
                            </button>
                          )}
                        </div>
                        
                        <div className="profile-inner-item">
                          <input 
                            type="range"
                            min="0"
                            max="100"
                            step="1"
                            className="cursor-pointer"
                            value={item.weight}
                            onChange={(e) => handleWeightChange(item.assetId, parseInt(e.target.value))}
                          />
                          <div className="profile-input pt-2">
                            <input 
                              type="number"
                              className=""
                              value={item.weight}
                              onChange={(e) => {
                                const numValue = parseInt(e.target.value, 0) || 0;
                                e.target.value = numValue.toString();
                                handleWeightChange(item.assetId, parseInt(e.target.value) || 0)
                              }}
                            />
                            <span className="" style={{fontSize:'24px'}}>%</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="center-group input-group item-center pt-4 flex-column">
                  <div className="text-center">
                    비중 합계: <span className={totalWeight === 100 ? "" : ""}>{totalWeight}%</span>
                  </div>
                  <button 
                    onClick={handleEqualizeWeights}
                    className="toss-btn toss-btn-secondary"
                  >
                    균등하게 나누기
                  </button>
                  {totalWeight !== 100 && (
                  <p className="text-center text-warning">
                    비중 합계가 100%가 되어야 계산이 가능합니다.
                  </p>
                  )}
                </div>
                {/* 초기 투자금 입력 (Initial Investment) */}
                <div className="input-group py-4">
                  <label className="">초기 투자금 (만원)</label>
                  <input 
                    type="text" 
                    className=""
                    value={isPrincipalFocused ? (principal === 0 ? '0' : principal.toString()) : principal.toLocaleString()}
                    onFocus={() => setIsPrincipalFocused(true)}
                    onBlur={() => setIsPrincipalFocused(false)}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, '');
                      setPrincipal(val === '' ? 0 : parseInt(val, 10));
                    }}
                  />
                </div>
                </div>

              {/* 월 적립금 입력 (Monthly Investment) */}
              <div className="input-group py-4">
                <label className="">월 적립금 (만원)</label>
                <input 
                  type="text" 
                  className=""
                  value={isMonthlyFocused ? (monthlyAddition === 0 ? '0' : monthlyAddition.toString()) : monthlyAddition.toLocaleString()}
                  onFocus={() => setIsMonthlyFocused(true)}
                  onBlur={() => setIsMonthlyFocused(false)}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9]/g, '');
                    setMonthlyAddition(val === '' ? 0 : parseInt(val, 10));
                  }}
                />
              </div>

              {/* 투자 기간 설정 (Investment Duration) */}
              <div className="input-group py-4">
                <div className="flex justify-between items-center mb-2">
                  <label className="">투자 기간: {duration}년</label>
                </div>
                <input 
                  type="range"
                  min="5"
                  max="20"
                  step="1"
                  className="toss-range"
                  value={duration}
                  onChange={(e) => setDuration(parseInt(e.target.value))}
                />
                <div className="flex justify-between text-xs text-gray-400 px-1 mt-1">
                  <span>5년</span>
                  <span>10년</span>
                  <span>15년</span>
                  <span>20년</span>
                </div>
              </div>

              {/* 재투자 여부 선택 (Reinvestment Selection) */}
              <div className="py-4 input-group">
                <label className="">배당금/이자 자동 재투자 여부</label>
                <div className="cursor-pointer reinvestment-container" onClick={() => setIsReinvest(!isReinvest)}>
                  <input 
                    type="checkbox" 
                    id="reinvest"
                    className="ios-toggle"
                    checked={isReinvest}
                    onChange={(e) => setIsReinvest(e.target.checked)}
                  />
                  <label htmlFor="reinvest" className="cursor-pointer">
                    {isReinvest ? "배당 재투자 활성화됨" : "배당 재투자 비활성화됨"}
                  </label>
                </div>
              </div>
              {/* 계산 실행 버튼 (Toss Style) */}
              <div className="center-group py-4">
                <button 
                  onClick={handleCalculate}
                  disabled={totalWeight !== 100}
                  className={`toss-btn toss-btn-large ${totalWeight === 100 ? 'toss-btn-primary' : ''}`}
                >
                  시뮬레이션 계산하기
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 오른쪽: 결과 대시보드 및 차트 섹션 */}
        <div className="">
          {!isCalculated ? (
            /* 계산 전 안내 메시지 */
            <div className="rounded-xl">
              <TrendingUp className="" />
              <p className="">설정을 완료한 후 [시뮬레이션 계산하기] 버튼을 눌러주세요.</p>
              <p className="">{duration}년 뒤의 예상 자산 변화를 한눈에 확인할 수 있습니다.</p>
            </div>
          ) : (
            <>
              {/* 주요 지표 요약 그리드 (6가지 지표) */}
              <div className="summary-grid">
                <div className="summary-card">
                  <p className="summary-label">총 투자원금</p>
                  {totalInvestedPrincipal < 10000 ? (
                    <h3 className="summary-value">{totalInvestedPrincipal.toLocaleString()} 만원</h3>
                  ) : (
                    <h3 className="summary-value">{(Math.round(totalInvestedPrincipal/100)/100).toLocaleString()} 억</h3>
                  )}
                  
                </div>
                <div className="summary-card highlight-blue">
                  <p className="summary-label">예상 자산</p>
                  {finalData?.총자산 < 10000 ? (
                    <h3 className="summary-value">{finalData?.총자산.toLocaleString()} 만원</h3>
                  ) : (
                    <h3 className="summary-value">{(Math.round(finalData?.총자산/100)/100).toLocaleString()} 억</h3>
                  )}
                </div>
                <div className="summary-card">
                  <p className="summary-label">자산 수익률</p>
                  <h3 className={`summary-value ${totalReturnRate >= 0 ? 'text-blue' : 'text-red'}`}>
                    {totalReturnRate.toFixed(1)}%
                  </h3>
                </div>
                <div className="summary-card">
                  <p className="summary-label">누적 배당소득세</p>
                  {finalData?.누적세금 < 10000 ? (
                    <h3 className="summary-value" style={{ color: '#f04452' }}>{finalData?.누적세금.toLocaleString()} 만원</h3>
                  ) : (
                    <h3 className="summary-value" style={{ color: '#f04452' }}>{(Math.round(finalData?.누적세금/100)/100).toLocaleString()} 억</h3>
                  )}
                  
                </div>
                <div className="summary-card">
                  <p className="summary-label">누적 배당금(세후)</p>
                  {finalData?.누적배당금 < 10000 ? (
                    <h3 className="summary-value">{finalData?.누적배당금.toLocaleString()} 만원</h3>
                  ) : (
                    <h3 className="summary-value">{(Math.round(finalData?.누적배당금/100)/100).toLocaleString()} 억</h3>
                  )}
                </div>
                <div className="summary-card">
                  <p className="summary-label">연배당률</p>
                  <h3 className="summary-value">{portfolioYield.toFixed(2)}%</h3>
                </div>
              </div>

              {/* 연도별 배당금 요약 테이블 */}
              <div className="p-6 rounded-xl mb-6">
                <h2 className="toss-table-title">
                  <Calendar className="w-5 h-5 text-blue-500" />
                  연도별 예상 배당금 요약
                </h2>
                <div className="toss-table-wrapper">
                  <table className="toss-table">
                    <thead>
                      <tr>
                        <th>연도</th>
                        <th>당해 배당금(세전)</th>
                        <th>배당소득세(15.4%)</th>
                        <th>세후 배당금</th>
                        <th>월평균(세후)</th>
                        <th>누적 배당금(세후)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((row, idx) => (
                        <tr key={idx}>
                          <td>{row.year}</td>
                          {row.당해배당금 < 10000 ? (
                            <td>{row.당해배당금.toLocaleString()} 만원</td>
                          ) : (
                            <td>{(Math.round(row.당해배당금/100)/100).toLocaleString()} 억</td>
                          )}
                          {row.당해세금 < 10000 ? (
                            <td style={{ color: '#f04452' }}>-{row.당해세금.toLocaleString()} 만원</td>
                          ) : (
                            <td style={{ color: '#f04452' }}>{(Math.round(row.당해세금/100)/100).toLocaleString()} 억</td>
                          )}
                          {row.당해세후배당금 < 10000 ? (
                            <td style={{ fontWeight: 'bold' }}>{row.당해세후배당금.toLocaleString()} 만원</td>
                          ) : (
                            <td style={{ fontWeight: 'bold' }}>{(Math.round(row.당해세후배당금/100)/100).toLocaleString()} 억</td>
                          )}
                          <td>{Math.round(row.당해세후배당금 / 12).toLocaleString()} 만원</td>
                          {row.누적배당금 < 10000 ? (
                            <td>{row.누적배당금.toLocaleString()} 만원</td>
                          ) : (
                            <td>{(Math.round(row.누적배당금/100)/100).toLocaleString()} 억</td>
                          )}
                          
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 자산 성장 시각화 차트 */}
              <div className="p-6 rounded-xl">
                <h2 className="">자산 성장 그래프</h2>
                <div className="h-80" ref={chartRef}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={results} margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
                      <defs>
                        <linearGradient id="colorDividends" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10B981" stopOpacity={0.3}/>
                          <stop offset="95%" stopColor="#10B981" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F3F4F6" />
                      <XAxis 
                        dataKey="year" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fill: '#9CA3AF', fontSize: 12 }}
                        dy={10}
                      />
                      <YAxis 
                        yAxisId="left" 
                        tickFormatter={(val) => `${val.toLocaleString()}만`} 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fill: '#9CA3AF', fontSize: 12 }}
                      />
                      <YAxis 
                        yAxisId="right" 
                        orientation="right" 
                        tickFormatter={(val) => `${val.toLocaleString()}만`} 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fill: '#9CA3AF', fontSize: 12 }}
                      />
                      <Tooltip 
                        contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }}
                        formatter={(value) => {
                          const num = Number(String(value));
                          if(num < 10000)
                            return `${num?.toLocaleString()}만원`;
                          else
                            return `${(Math.round(num/100)/100)?.toLocaleString()}억`
                        }}
                      />
                      <Legend verticalAlign="top" height={36}/>
                      <Area 
                        yAxisId="left"
                        type="monotone" 
                        dataKey="누적배당금"
                        name="누적 배당금"
                        stroke="#10B981" 
                        fillOpacity={1} 
                        fill="url(#colorDividends)" 
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                      <Bar 
                        yAxisId="right" 
                        dataKey="당해세후배당금"
                        name="세후 배당금"
                        barSize={20} 
                        fill="#60A5FA" 
                        radius={[4, 4, 0, 0]} 
                        isAnimationActive={false}
                      />
                      <Line 
                        yAxisId="left" 
                        type="monotone" 
                        dataKey="총자산"
                        name="예상 자산"
                        stroke="#2563EB" 
                        strokeWidth={3} 
                        dot={{ r: 4, fill: '#2563EB', strokeWidth: 2, stroke: '#fff' }} 
                        activeDot={{ r: 6, strokeWidth: 0 }} 
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex gap-2 mt-4">
                  <button 
                    onClick={handleExportCSV}
                    className="toss-btn toss-btn-secondary"
                  >
                    <Download className="w-4 h-4" />
                    CSV 다운로드
                  </button>
                </div>
              </div>
              {/* 추천 상품 정보 섹션 */}
              <div className="p-6 rounded-xl">
                <h2 className="">투자 성향 분석</h2>
                <div className="recommendation-grid">
                  {/* 안정형 카드 */}
                  <div className={`recommend-card ${investmentType === 'conservative' ? 'active-conservative' : ''} hover:border-blue-500 cursor-pointer`}>
                    {investmentType === 'conservative' && <span className="toss-badge-active mb-2">나의 성향</span>}
                    <div className="">
                      <ShieldCheck className="" />
                      <h3 className="">안정형 (단기채)</h3>
                    </div>
                    <p className="">원금 손실을 최소화하며 달러 자산과 이자를 확보합니다.</p>
                    <ul>
                      <li>SGOV</li>
                      <li>SCHD</li>
                    </ul>
                  </div>

                  {/* 성장형 카드 */}
                  <div className={`recommend-card ${investmentType === 'balanced' ? 'active-balanced' : ''} hover:border-green-500 cursor-pointer`}>
                    {investmentType === 'balanced' && <span className="toss-badge-active mb-2" style={{backgroundColor: '#e6f4ea', color: '#1e8e3e'}}>나의 성향</span>}
                    <div className="">
                      <TrendingUp className="" />
                      <h3 className="">고배당/현금흐름형</h3>
                    </div>
                    <p className="">당장의 현금흐름(제2의 월급) 창출에 목적을 둡니다.</p>
                    <ul>
                      <li>JEPI</li>
                      <li>리얼티인컴(O)</li>
                    </ul>
                  </div>

                  {/* 고배당형 카드 */}
                  <div className={`recommend-card ${investmentType === 'aggressive' ? 'active-aggressive' : ''} hover:border-purple-500 cursor-pointer`}>
                    {investmentType === 'aggressive' && <span className="toss-badge-active mb-2" style={{backgroundColor: '#f3e8ff', color: '#7e22ce'}}>나의 성향</span>}
                    <div className="">
                      <DollarSign className="" />
                      <h3 className="">초고배당/위험형</h3>
                    </div>
                    <p className="">배당을 극대화하여 많은 현금흐름 창출하는 것에 목적을 둡니다. 위험성이 높습니다.</p>
                    <ul>
                      <li>NVDY</li>
                      <li>JEPQ</li>
                    </ul>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
