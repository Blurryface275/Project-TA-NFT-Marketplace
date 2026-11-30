// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {TicketContract} from "../src/TicketContract.sol";
import {MarketplaceContract} from "../src/MarketplaceContract.sol";

// Deploy kedua kontrak dan sambungkan. Deployer = wallet admin backend
// (owner, systemSigner EIP-712, dan relayer marketplace).
// Event dan kategori TIDAK dibuat di sini: didaftarkan backend dari MySQL (MySQL dulu, baru on-chain).
contract DeployScript is Script {
    function run() external {
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address admin = vm.addr(deployerPrivateKey);
        console.log("Deployer / wallet admin:", admin);

        vm.startBroadcast(deployerPrivateKey);

        TicketContract ticket = new TicketContract();
        ticket.setSystemSigner(admin);

        MarketplaceContract marketplace = new MarketplaceContract(address(ticket), admin);
        ticket.setMarketplace(address(marketplace));

        vm.stopBroadcast();

        console.log("TicketContract:", address(ticket));
        console.log("MarketplaceContract:", address(marketplace));
    }
}
