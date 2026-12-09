'use strict';
importScripts('funding.js?v=20261027-funding-cursor-1','timeframes.js?v=20261107-result-reuse-1','indicators.js?v=20261025-backtest-1','backtest-bars.js?v=20261107-responsive-backup-1','bollinger.js?v=20261208-bollinger-20','backtest-engine.js?v=20261208-bollinger-20');
onmessage=event=>{
 const {id,mode,dataset,config}=event.data;
 try{
  let result;const onProgress=progress=>postMessage({id,progress});onProgress({phase:'prepare',timeframe:config.timeframe});
  if(mode==='compare')result=BacktestEngine.runAllTimeframes(dataset.timeframeCandles,dataset.fundingRecords,config,{equityMaxPoints:5000,supportCandles:dataset.supportCandles,onProgress});
  else if(mode==='optimize')result=BacktestEngine.optimizeStrategy(dataset.timeframeCandles[config.timeframe],dataset.fundingRecords,{baseConfig:config,minTrades:2,minuteCandles:dataset.timeframeCandles['1m'],supportCandles:dataset.supportCandles?.[BacktestEngine.supportTimeframes[config.timeframe]],onProgress});
  else result=BacktestEngine.runBacktest(dataset.timeframeCandles[config.timeframe],dataset.fundingRecords,config,{minuteCandles:dataset.timeframeCandles['1m'],supportCandles:dataset.supportCandles?.[BacktestEngine.supportTimeframes[config.timeframe]],equityMaxPoints:5000,onProgress});
  postMessage({id,result});
 }catch(error){postMessage({id,error:error.message});}
};
