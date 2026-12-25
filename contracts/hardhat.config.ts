import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatEthersChaiMatchers from "@nomicfoundation/hardhat-ethers-chai-matchers";
import hardhatMocha from "@nomicfoundation/hardhat-mocha";
import { defineConfig } from "hardhat/config";

export default defineConfig({
  plugins: [hardhatEthers, hardhatEthersChaiMatchers, hardhatMocha],
  solidity: {
    version: "0.8.24",
    settings: { optimizer: { enabled: true, runs: 200 } },
  },
  paths: {
    sources: "./src",
    tests: { mocha: "./test" },
    cache: "./cache",
    artifacts: "./artifacts",
  },
  networks: {
    // Anvil runs in Docker (docker compose up -d chain).
    anvil: { type: "http", chainType: "l1", url: process.env.RPC_URL ?? "http://127.0.0.1:8545", chainId: 31337 },
  },
});
