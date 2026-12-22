import * as S from '@stellar/stellar-sdk';
export const network=S.Networks.TESTNET;
export const token=S.Asset.native().contractId(network);
export function routes(pool,equal=false){
  return ['A','B'].map((customer,i)=>{
    const id=String(2n**53n+BigInt(i));
    return {customer,id,w:S.encodeMuxedContractAddress(pool,id),units:equal?'500000000':i?'830000000':'170000000'};
  });
}
